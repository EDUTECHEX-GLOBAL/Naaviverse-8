const fs = require("fs");
const path = require("path");
const AWS = require("aws-sdk");
const XLSX = require("xlsx");
const { logS3DatasetStart, logS3DatasetResult } = require("../utils/executionLogger");

/**
 * Custom error class for S3 Marketplace operations so callers can distinguish
 * configuration, network, authentication, missing-file, and Excel-format errors
 * without exposing sensitive AWS credentials.
 */
class S3MarketplaceError extends Error {
  constructor(message, code = "S3_MARKETPLACE_ERROR", statusCode = 500, cause = null) {
    super(message);
    this.name = "S3MarketplaceError";
    this.code = code;
    this.statusCode = statusCode;
    if (cause) {
      this.causeCode = cause.code || cause.name || null;
    }
  }
}

const DEFAULT_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

/**
 * Maps Excel Category labels to Naavi Marketplace categories while preserving
 * the original Excel category in `originalCategory`.
 */
const CATEGORY_MAP = {
  "mentor network / advisory": "mentor",
  "mentor": "mentor",
  "vendor (test prep/platform)": "vendor",
  "vendor": "vendor",
  "institution (prep/boarding school)": "institution",
  "institution": "institution",
  "distributor / educational agency": "distributor",
  "distributor": "distributor",
  "resource": "resource",
};

const VALID_NAAVI_CATEGORIES = new Set(["mentor", "vendor", "distributor", "institution", "resource"]);
const VALID_LAYERS = new Set(["macro", "micro", "nano"]);

const INR_PER_USD = Number(process.env.NAAVI_INR_PER_USD) || 84;

function parseFeeNumber(raw) {
  if (raw === "" || raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? Math.max(0, raw) : null;
  const cleaned = String(raw).replace(/[^0-9.]/g, "").trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.max(0, num) : null;
}

/**
 * Splits comma-separated "Courses Offered" entries while keeping parenthetical lists intact
 * (e.g., "Mathematics (Algebra, Geometry, Precalculus, Calculus)" stays one clean entry).
 */
function splitCoursesOffered(raw = "") {
  const str = String(raw || "").trim();
  if (!str) return [];
  const out = [];
  let buf = "";
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "(") {
      depth += 1;
      buf += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      buf += ch;
    } else if (ch === "," && depth === 0) {
      const entry = buf.trim();
      if (entry) out.push(entry);
      buf = "";
    } else {
      buf += ch;
    }
  }
  const tail = buf.trim();
  if (tail) out.push(tail);
  return out;
}

function computeReputationScore(item = {}) {
  const placement = Number(item.placementRate);
  const normPlacement = Number.isFinite(placement) && placement > 0
    ? (placement > 1 ? placement / 100 : placement)
    : 0.85;
  const target = String(item.outcomes || "").toLowerCase();
  const trust = String(item.accreditation || "").toLowerCase();
  let bonus = 0;
  if (/\btop 10\b/.test(target)) bonus += 0.08;
  else if (/\btop 20\b/.test(target) || target.includes("iits, iisc")) bonus += 0.05;
  else if (target.includes("ivy") || /\btop 30\b/.test(target)) bonus += 0.03;
  else if (/\btop 50\b/.test(target)) bonus += 0.015;

  if (trust.startsWith("verified hq")) bonus += 0.06;
  else if (trust.startsWith("verified")) bonus += 0.03;

  return Math.round((normPlacement + bonus) * 10000) / 10000;
}

function classifyS3Layer({ rawLayer, feeValue, hasValidFee, isFree, mappedCategory, targetUniversities = "", currency = "USD" }) {
  const explicit = String(rawLayer || "").trim().toLowerCase();
  if (VALID_LAYERS.has(explicit)) return explicit;
  if (!hasValidFee || isFree || feeValue === 0) return "macro";
  if (/\btop 10\b/i.test(String(targetUniversities))) return "nano";

  // Single-row fallback thresholds (refined per category + country by assignBalancedS3Tiers)
  const usdEquiv = String(currency).toUpperCase() === "INR" ? feeValue / INR_PER_USD : feeValue;
  const cutoffs = {
    vendor: { macroMax: 3600, microMax: 5600 },
    distributor: { macroMax: 3700, microMax: 5200 },
    mentor: { macroMax: 10250, microMax: 15500 },
    institution: { macroMax: 44000, microMax: 55000 },
  }[mappedCategory] || { macroMax: 4000, microMax: 10000 };

  if (usdEquiv <= cutoffs.macroMax) return "macro";
  if (usdEquiv <= cutoffs.microMax) return "micro";
  return "nano";
}

/**
 * Assigns balanced Macro (free + low-budget), Micro (medium-budget), and
 * Nano (high-reputation / elite / premium-price) tiers within each (category, country)
 * group so INR and USD economies are tiered fairly without currency distortion.
 */
function assignBalancedS3Tiers(items = []) {
  const byGroup = new Map();
  for (const item of items) {
    const key = `${item.category || "resource"}__${(item.country || "USA").toLowerCase()}`;
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(item);
  }

  for (const [, group] of byGroup.entries()) {
    const freeRows = [];
    const paidRows = [];
    for (const item of group) {
      item.reputationScore = computeReputationScore(item);
      if ((Number(item.price) || 0) === 0) {
        freeRows.push(item);
      } else {
        paidRows.push(item);
      }
    }

    for (const item of freeRows) {
      const explicitRaw = String(item.rawColumns?.Layer || item.rawColumns?.layer || "").trim().toLowerCase();
      item.layer = VALID_LAYERS.has(explicitRaw) ? explicitRaw : "macro";
      item.tierLabel = "Free Tier";
    }

    paidRows.sort((a, b) => {
      const feeDiff = (Number(a.price) || 0) - (Number(b.price) || 0);
      if (feeDiff !== 0) return feeDiff;
      return (Number(a.reputationScore) || 0) - (Number(b.reputationScore) || 0);
    });

    const nPaid = paidRows.length;
    const cut1 = freeRows.length >= nPaid ? Math.floor(nPaid * 0.15) : Math.floor(nPaid * 0.33);
    const cut2 = freeRows.length >= nPaid ? Math.floor(nPaid * 0.55) : Math.floor(nPaid * 0.67);

    paidRows.forEach((item, pos) => {
      const explicitRaw = String(item.rawColumns?.Layer || item.rawColumns?.layer || "").trim().toLowerCase();
      const targetStr = String(item.outcomes || "").toLowerCase();

      let tier;
      if (VALID_LAYERS.has(explicitRaw)) {
        tier = explicitRaw;
      } else if (/\btop 10\b/.test(targetStr)) {
        tier = "nano";
      } else if (pos < cut1) {
        tier = "macro";
      } else if (pos < cut2) {
        tier = "micro";
      } else {
        tier = "nano";
      }

      item.layer = tier;
      item.tierLabel =
        tier === "macro"
          ? "Low Budget"
          : tier === "micro"
            ? "Medium Budget"
            : "Premium & High Reputation";
    });
  }

  return items;
}

class S3MarketplaceService {
  constructor(options = {}) {
    this._cache = null;
    this._inFlightPromise = null;
    this._defaultTtlMs =
      Number(options.cacheTtlMs || process.env.S3_MARKETPLACE_CACHE_TTL_MS) || DEFAULT_CACHE_TTL_MS;
    this._s3ClientFactory = options.s3ClientFactory || null;
  }

  /**
   * Reads S3 configuration from environment variables (or optional overrides).
   * Never hardcodes credentials or bucket names.
   */
  getConfig(overrides = {}) {
    const region = (overrides.region ?? process.env.AWS_REGION ?? "").trim();
    const bucket = (overrides.bucket ?? process.env.AWS_S3_BUCKET ?? "").trim();
    const accessKeyId = (overrides.accessKeyId ?? process.env.AWS_ACCESS_KEY_ID ?? "").trim();
    const secretAccessKey = (overrides.secretAccessKey ?? process.env.AWS_SECRET_ACCESS_KEY ?? "").trim();
    const fileKey = (overrides.fileKey ?? process.env.AWS_MARKETPLACE_FILE_KEY ?? "").trim();

    const missing = [];
    if (!region) missing.push("AWS_REGION");
    if (!bucket) missing.push("AWS_S3_BUCKET");
    if (!accessKeyId) missing.push("AWS_ACCESS_KEY_ID");
    if (!secretAccessKey) missing.push("AWS_SECRET_ACCESS_KEY");
    if (!fileKey) missing.push("AWS_MARKETPLACE_FILE_KEY");

    if (missing.length > 0) {
      throw new S3MarketplaceError(
        `Missing required S3 Marketplace configuration: ${missing.join(", ")}`,
        "CONFIG_ERROR",
        500
      );
    }

    return { region, bucket, accessKeyId, secretAccessKey, fileKey };
  }

  /**
   * Creates an AWS S3 client using explicit environment credentials.
   */
  _createS3Client(config) {
    if (typeof this._s3ClientFactory === "function") {
      return this._s3ClientFactory(config);
    }

    return new AWS.S3({
      region: config.region,
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      signatureVersion: "v4",
      httpOptions: {
        connectTimeout: 10000,
        timeout: 30000,
      },
    });
  }

  /**
   * Translates AWS SDK errors into safe, actionable S3MarketplaceError instances
   * without leaking credentials.
   */
  _mapAwsError(err, config) {
    if (err instanceof S3MarketplaceError) return err;

    const code = err?.code || err?.name || "";
    const statusCode = err?.statusCode || 500;

    if (code === "NoSuchKey" || code === "NotFound" || statusCode === 404) {
      return new S3MarketplaceError(
        `Marketplace Excel file not found in S3 (bucket: ${config.bucket}, key: ${config.fileKey})`,
        "NOT_FOUND",
        404,
        err
      );
    }

    if (code === "NoSuchBucket") {
      return new S3MarketplaceError(
        `Configured S3 bucket does not exist: ${config.bucket}`,
        "NOT_FOUND",
        404,
        err
      );
    }

    if (
      code === "AccessDenied" ||
      code === "InvalidAccessKeyId" ||
      code === "SignatureDoesNotMatch" ||
      code === "CredentialsError" ||
      statusCode === 403 ||
      statusCode === 401
    ) {
      return new S3MarketplaceError(
        `S3 authentication or permission error (${code || statusCode}) while accessing ${config.bucket}/${config.fileKey}`,
        "AUTH_ERROR",
        403,
        err
      );
    }

    if (
      code === "NetworkingError" ||
      code === "TimeoutError" ||
      code === "UnknownEndpoint" ||
      code === "ECONNREFUSED" ||
      code === "ENOTFOUND" ||
      code === "ETIMEDOUT"
    ) {
      return new S3MarketplaceError(
        `Network error connecting to S3 (${code}): ${err.message}`,
        "NETWORK_ERROR",
        503,
        err
      );
    }

    return new S3MarketplaceError(
      `Failed to retrieve Marketplace Excel from S3: ${err?.message || "Unknown error"}`,
      "S3_ERROR",
      502,
      err
    );
  }

  /**
   * Maps Excel Category string to Naavi Marketplace category.
   */
  _mapCategory(rawCategory) {
    const clean = String(rawCategory || "").trim();
    const lower = clean.toLowerCase();

    if (CATEGORY_MAP[lower]) {
      return CATEGORY_MAP[lower];
    }
    if (lower.includes("mentor")) return "mentor";
    if (lower.includes("vendor")) return "vendor";
    if (lower.includes("institution")) return "institution";
    if (lower.includes("distributor")) return "distributor";
    if (VALID_NAAVI_CATEGORIES.has(lower)) return lower;
    return "resource";
  }

  /**
   * Derives a 1.0 - 5.0 star rating from Top-Choice Placement Rate (0..1 or 0..100).
   */
  _deriveRating(placementRate) {
    const num = Number(placementRate);
    if (!Number.isFinite(num) || num <= 0) return 4.2;
    const normalized = num > 1 ? num / 100 : num;
    const clamped = Math.min(1, Math.max(0, normalized));
    return Math.round((3.5 + clamped * 1.5) * 100) / 100;
  }

  /**
   * Parses and validates an XLSX buffer from S3 into structured Marketplace items.
   */
  parseWorkbookBuffer(buffer, s3Metadata = {}) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
      throw new S3MarketplaceError("Invalid Excel file: empty or non-buffer payload", "INVALID_EXCEL", 422);
    }

    // XLSX files are ZIP archives starting with PK\x03\x04
    const isZipHeader = buffer[0] === 0x50 && buffer[1] === 0x4b;
    if (!isZipHeader) {
      throw new S3MarketplaceError(
        "Invalid Excel file: payload is not a valid .xlsx workbook",
        "INVALID_EXCEL",
        422
      );
    }

    let workbook;
    try {
      workbook = XLSX.read(buffer, { type: "buffer" });
    } catch (err) {
      throw new S3MarketplaceError(
        `Invalid Excel file: failed to parse workbook (${err.message})`,
        "INVALID_EXCEL",
        422,
        err
      );
    }

    if (!workbook || !Array.isArray(workbook.SheetNames) || workbook.SheetNames.length === 0) {
      throw new S3MarketplaceError("Invalid Excel file: workbook contains no sheets", "INVALID_EXCEL", 422);
    }

    const sheetRowCounts = {};
    const parsedSheets = {};

    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });
      sheetRowCounts[sheetName] = rows.length;
      parsedSheets[sheetName] = rows;
    }

    // Select the primary directory sheet
    let directorySheetName = workbook.SheetNames.find((name) =>
      name.toLowerCase().includes("directory")
    );

    if (!directorySheetName) {
      directorySheetName = workbook.SheetNames.find((name) => {
        const rows = parsedSheets[name];
        if (!rows || rows.length === 0) return false;
        const cols = Object.keys(rows[0]).map((c) => c.toLowerCase());
        return cols.includes("organization name") || cols.includes("name");
      });
    }

    if (!directorySheetName) {
      directorySheetName = workbook.SheetNames[0];
    }

    const rawRows = parsedSheets[directorySheetName] || [];
    if (rawRows.length === 0) {
      throw new S3MarketplaceError(
        `Marketplace Excel dataset is empty (sheet: ${directorySheetName})`,
        "EMPTY_DATASET",
        422
      );
    }

    const items = [];
    const seenIds = new Set();
    const seenOrgKeys = new Set();
    let duplicateCount = 0;
    let skippedRowCount = 0;

    for (let idx = 0; idx < rawRows.length; idx++) {
      const row = rawRows[idx];
      if (!row || typeof row !== "object") {
        skippedRowCount++;
        continue;
      }

      const rawId = row["ID"] ?? row["id"] ?? "";
      const orgName = String(row["Organization Name"] ?? row["name"] ?? "").trim();
      const rawCategory = String(row["Category"] ?? row["category"] ?? "").trim();

      // Skip summary/footer rows (e.g., "TOTAL / AVG") or blank rows
      if (!orgName || String(rawId).toUpperCase().includes("TOTAL")) {
        skippedRowCount++;
        continue;
      }

      const idNum = Number(rawId);
      const recordIdKey = Number.isFinite(idNum) && idNum > 0 ? String(idNum) : String(rawId || idx + 1).trim();
      const mappedCategory = this._mapCategory(rawCategory);
      const orgDedupeKey = `${orgName.toLowerCase()}__${mappedCategory}`;

      if (seenIds.has(recordIdKey) || seenOrgKeys.has(orgDedupeKey)) {
        duplicateCount++;
        continue;
      }
      seenIds.add(recordIdKey);
      seenOrgKeys.add(orgDedupeKey);

      const country = String(row["Country"] ?? row["country"] ?? "USA").trim() || "USA";
      const rawFeeUsd = row["Est. Annual Program Fee (USD)"];
      const rawFeeInr = row["Est. Annual Program Fee (INR)"];
      const parsedUsd = parseFeeNumber(rawFeeUsd);
      const parsedInr = parseFeeNumber(rawFeeInr);

      let currency = String(row["Currency"] ?? row["currency"] ?? "").trim().toUpperCase();
      if (!currency) {
        if (parsedInr !== null && parsedUsd === null) currency = "INR";
        else if (country.toLowerCase() === "india") currency = "INR";
        else currency = "USD";
      }

      const nativeFee = currency === "INR"
        ? (parsedInr !== null ? parsedInr : parsedUsd)
        : (parsedUsd !== null ? parsedUsd : parsedInr);
      const hasValidFee = nativeFee !== null;
      const feeValue = hasValidFee ? nativeFee : 0;
      const isFree = hasValidFee && feeValue === 0;
      const estimatedCostUsd = currency === "INR"
        ? Math.round((feeValue / INR_PER_USD) * 100) / 100
        : feeValue;

      const servicesOffered = String(row["Services Offered"] ?? "").trim();
      const targetUniversities = String(
        row["Target Universities"] ?? row["Target US Universities"] ?? ""
      ).trim();
      const gradeFocus = String(row["Grade Focus"] ?? "").trim();
      const headquarters = String(row["Headquarters (City, State)"] ?? "").trim();
      const region = String(row["Region"] ?? row["US Region"] ?? "").trim();
      const website = String(row["Website"] ?? "").trim();
      const notes = String(row["Notes & Description"] ?? "").trim();
      const accreditation = String(row["Accreditation / Trust Signal"] ?? "").trim();
      const coursesOffered = String(row["Courses Offered"] ?? row["courses_offered"] ?? "").trim();
      const coursesList = splitCoursesOffered(coursesOffered);
      const isVerifiedProvider = /^verified\b/i.test(accreditation);
      const placementRate = Number(row["Top-Choice Placement Rate"]);

      const layer = classifyS3Layer({
        rawLayer: row["Layer"] ?? row["layer"] ?? "",
        feeValue,
        hasValidFee,
        isFree,
        mappedCategory,
        targetUniversities,
        currency,
      });

      const datasetFileName = s3Metadata.key ? path.basename(String(s3Metadata.key)) : "US_India_Prep_Directory_With_Courses_4300.xlsx";

      const item = {
        _id: `s3_mkt_${recordIdKey}`,
        excelId: Number.isFinite(idNum) ? idNum : recordIdKey,
        name: orgName,
        role: mappedCategory,
        category: mappedCategory,
        originalCategory: rawCategory,
        layer,
        access: isFree ? "Free" : "Paid",
        cost: hasValidFee ? String(feeValue) : "0",
        price: feeValue,
        currency,
        country,
        estimatedCostUsd,
        goal: servicesOffered,
        outcomes: targetUniversities,
        features: notes,
        coursesOffered,
        coursesList,
        duration: gradeFocus || "Grades 9-12",
        gradeFocus,
        headquarters,
        region,
        usRegion: region,
        website,
        accreditation,
        isVerifiedProvider,
        placementRate: Number.isFinite(placementRate) ? placementRate : null,
        average_rating: this._deriveRating(placementRate),
        discount: "None",
        partner_email: "",
        checkoutType: website ? "external" : "internal",
        partnerType: rawCategory || mappedCategory,
        status: "active",
        sourceType: "s3_excel",
        datasetSource: datasetFileName,
        // Preserve original Excel column names & values (compatible with US, US+India, and Courses Offered schemas)
        rawColumns: {
          ID: row["ID"],
          Country: country,
          "Organization Name": orgName,
          Category: rawCategory,
          "Grade Focus": gradeFocus,
          "Services Offered": servicesOffered,
          "Courses Offered": coursesOffered,
          "Headquarters (City, State)": headquarters,
          Region: region,
          "US Region": region,
          Website: website,
          "Target Universities": targetUniversities,
          "Target US Universities": targetUniversities,
          Currency: currency,
          "Est. Annual Program Fee (USD)": rawFeeUsd,
          "Est. Annual Program Fee (INR)": rawFeeInr,
          "Top-Choice Placement Rate": row["Top-Choice Placement Rate"],
          "Accreditation / Trust Signal": accreditation,
          "Notes & Description": notes,
        },
        createdAt: s3Metadata.lastModified || new Date().toISOString(),
      };

      items.push(item);
    }

    if (items.length === 0) {
      throw new S3MarketplaceError(
        `Marketplace Excel dataset has no valid records after validation (sheet: ${directorySheetName})`,
        "EMPTY_DATASET",
        422
      );
    }

    // Distribute all valid rows cleanly across Macro / Micro / Nano per (category, country)
    assignBalancedS3Tiers(items);

    const datasetVersion = s3Metadata.etag
      ? `${s3Metadata.etag.replace(/"/g, "")}:${items.length}`
      : `v_${Date.now()}:${items.length}`;

    return {
      items,
      metadata: {
        bucket: s3Metadata.bucket || null,
        key: s3Metadata.key || null,
        region: s3Metadata.region || null,
        etag: s3Metadata.etag || null,
        lastModified: s3Metadata.lastModified || null,
        contentLength: s3Metadata.contentLength || buffer.length,
        versionId: s3Metadata.versionId || null,
        datasetVersion,
        loadedAt: new Date().toISOString(),
        sheetNames: workbook.SheetNames,
        primarySheet: directorySheetName,
        sheetRowCounts,
        totalRawRows: rawRows.length,
        validRowCount: items.length,
        duplicateCount,
        skippedRowCount,
      },
    };
  }

  /**
   * Fetches object metadata from S3 using headObject to detect updates
   * without downloading the entire workbook.
   */
  async _headObject(s3, config) {
    try {
      const head = await s3
        .headObject({ Bucket: config.bucket, Key: config.fileKey })
        .promise();
      return {
        etag: head.ETag || null,
        lastModified: head.LastModified ? new Date(head.LastModified).toISOString() : null,
        contentLength: head.ContentLength || 0,
        versionId: head.VersionId || null,
      };
    } catch (err) {
      throw this._mapAwsError(err, config);
    }
  }

  /**
   * Downloads and parses the Excel file from S3, updating the in-memory cache.
   */
  async _downloadAndParse(config, requestId = "s3_download") {
    const s3 = this._createS3Client(config);
    const t0 = Date.now();
    logS3DatasetStart({ requestId, bucket: config.bucket, fileKey: config.fileKey, operation: "Downloading and parsing dataset" });

    let response;
    try {
      response = await s3
        .getObject({ Bucket: config.bucket, Key: config.fileKey })
        .promise();
    } catch (err) {
      logS3DatasetResult({
        requestId,
        bucket: config.bucket,
        fileKey: config.fileKey,
        status: "Failed",
        cacheHit: false,
        durationMs: Date.now() - t0,
        error: err.message,
      });
      throw this._mapAwsError(err, config);
    }

    const s3Metadata = {
      bucket: config.bucket,
      key: config.fileKey,
      region: config.region,
      etag: response.ETag || null,
      lastModified: response.LastModified ? new Date(response.LastModified).toISOString() : null,
      contentLength: response.ContentLength || (response.Body ? response.Body.length : 0),
      versionId: response.VersionId || null,
    };

    const parsed = this.parseWorkbookBuffer(response.Body, s3Metadata);
    this._cache = {
      ...parsed,
      cachedAtMs: Date.now(),
    };

    logS3DatasetResult({
      requestId,
      bucket: config.bucket,
      fileKey: config.fileKey,
      status: "Success",
      recordsLoaded: parsed.items.length,
      cacheHit: false,
      durationMs: Date.now() - t0,
      etag: parsed.metadata.etag,
      datasetVersion: parsed.metadata.datasetVersion,
    });

    return {
      items: this._cache.items,
      metadata: { ...this._cache.metadata, cacheHit: false },
    };
  }

  /**
   * Returns the cached Marketplace dataset, or fetches/refreshes from S3 when
   * cache is cold, expired, or `forceRefresh` is true.
   * When TTL expires, checks S3 ETag/LastModified via headObject first to avoid
   * unnecessary downloads if the file has not changed.
   */
  async getMarketplaceDataset(options = {}) {
    const { forceRefresh = false, configOverrides = {}, requestId = "s3_fetch" } = options;
    const localPath = String(options.localPath ?? process.env.LOCAL_MARKETPLACE_XLSX_PATH ?? "").trim();
    if (localPath) {
      const resolvedPath = path.resolve(localPath);
      if (!fs.existsSync(resolvedPath)) {
        throw new S3MarketplaceError(
          `Local Marketplace Excel file not found at ${resolvedPath}.`,
          "LOCAL_FILE_NOT_FOUND",
          404
        );
      }
      const stat = fs.statSync(resolvedPath);
      const localEtag = `local_${stat.size}_${Math.floor(stat.mtimeMs)}`;
      const localMatchesCache =
        this._cache &&
        this._cache.metadata.bucket === "local_fs" &&
        this._cache.metadata.key === resolvedPath &&
        this._cache.metadata.etag === localEtag;
      if (!forceRefresh && localMatchesCache) {
        return {
          items: this._cache.items,
          metadata: { ...this._cache.metadata, cacheHit: true },
        };
      }
      const buffer = fs.readFileSync(resolvedPath);
      const parsed = this.parseWorkbookBuffer(buffer, {
        bucket: "local_fs",
        key: resolvedPath,
        region: "local",
        etag: localEtag,
        lastModified: stat.mtime.toISOString(),
        contentLength: stat.size,
      });
      this._cache = { ...parsed, cachedAtMs: Date.now() };
      return {
        items: this._cache.items,
        metadata: { ...this._cache.metadata, cacheHit: false },
      };
    }

    const config = this.getConfig(configOverrides);
    const now = Date.now();
    const ttlMs = Number(options.cacheTtlMs || this._defaultTtlMs);
    const t0 = Date.now();

    const cacheMatchesTarget =
      this._cache &&
      this._cache.metadata.bucket === config.bucket &&
      this._cache.metadata.key === config.fileKey;

    if (!forceRefresh && cacheMatchesTarget && now - this._cache.cachedAtMs < ttlMs) {
      logS3DatasetResult({
        requestId,
        bucket: config.bucket,
        fileKey: config.fileKey,
        status: "Success",
        recordsLoaded: this._cache.items.length,
        cacheHit: true,
        durationMs: Date.now() - t0,
        etag: this._cache.metadata.etag,
        datasetVersion: this._cache.metadata.datasetVersion,
      });
      return {
        items: this._cache.items,
        metadata: { ...this._cache.metadata, cacheHit: true },
      };
    }

    // Deduplicate concurrent S3 fetches
    if (this._inFlightPromise) {
      return this._inFlightPromise;
    }

    this._inFlightPromise = (async () => {
      try {
        if (!forceRefresh && cacheMatchesTarget) {
          const s3 = this._createS3Client(config);
          const head = await this._headObject(s3, config);
          if (
            head.etag &&
            this._cache.metadata.etag === head.etag &&
            this._cache.metadata.lastModified === head.lastModified
          ) {
            this._cache.cachedAtMs = Date.now();
            logS3DatasetResult({
              requestId,
              bucket: config.bucket,
              fileKey: config.fileKey,
              status: "Success",
              recordsLoaded: this._cache.items.length,
              cacheHit: true,
              revalidated: true,
              durationMs: Date.now() - t0,
              etag: head.etag,
              datasetVersion: this._cache.metadata.datasetVersion,
            });
            return {
              items: this._cache.items,
              metadata: { ...this._cache.metadata, cacheHit: true, revalidated: true },
            };
          }
        }
        return await this._downloadAndParse(config, requestId);
      } finally {
        this._inFlightPromise = null;
      }
    })();

    return this._inFlightPromise;
  }

  /**
   * Forces a refresh of the Marketplace dataset from S3.
   */
  async refreshMarketplaceDataset(configOverrides = {}) {
    return this.getMarketplaceDataset({ forceRefresh: true, configOverrides });
  }

  /**
   * Looks up a single S3 Marketplace item by its `_id` (e.g. `s3_mkt_1`) or numeric `excelId`.
   */
  async getItemById(id, options = {}) {
    const { items } = await this.getMarketplaceDataset(options);
    const target = String(id || "").trim();
    return items.find((item) => String(item._id) === target || String(item.excelId) === target) || null;
  }

  /**
   * Returns current cache/version status without exposing credentials.
   */
  getCacheStatus() {
    if (!this._cache) {
      return {
        cached: false,
        metadata: null,
      };
    }
    return {
      cached: true,
      ageMs: Date.now() - this._cache.cachedAtMs,
      ttlMs: this._defaultTtlMs,
      metadata: this._cache.metadata,
    };
  }

  /**
   * Clears the in-memory cache.
   */
  clearCache() {
    this._cache = null;
  }
}

const s3MarketplaceService = new S3MarketplaceService();

module.exports = {
  S3MarketplaceService,
  S3MarketplaceError,
  s3MarketplaceService,
  classifyS3Layer,
  assignBalancedS3Tiers,
  computeReputationScore,
  splitCoursesOffered,
};