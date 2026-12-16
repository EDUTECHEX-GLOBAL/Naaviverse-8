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

function classifyS3Layer({ rawLayer, feeValue, hasValidFee, isFree, mappedCategory, rawCategory, servicesOffered, notes }) {
  const explicit = String(rawLayer || "").trim().toLowerCase();
  if (VALID_LAYERS.has(explicit)) return explicit;
  if (!hasValidFee) return "unclassified";
  if (isFree || feeValue === 0) return "macro";

  const deliveryText = `${rawCategory || ""} ${servicesOffered || ""} ${notes || ""}`.toLowerCase();
  const evidenceText = `${servicesOffered || ""} ${notes || ""}`;
  const isMentorOrAdvisory =
    mappedCategory === "mentor" ||
    /\b(mentor|advisory|counseling|counselling)\b/i.test(String(rawCategory || ""));
  const hasExplicitOneOnOne =
    isMentorOrAdvisory &&
    /\b(1-on-1|1:1|one-on-one|private\s+1:1|individualized|individualised)\b/i.test(evidenceText);
  if (hasExplicitOneOnOne) {
    return "nano";
  }

  const isStructuredProgramOrInstitution =
    ["vendor", "institution", "distributor"].includes(mappedCategory) ||
    /\b(standardized test prep|research institute|credit-bearing|platform|curriculum|academy|pathway|course|research placement|chancing|agency)\b/.test(deliveryText);
  if (isStructuredProgramOrInstitution) {
    return "micro";
  }

  return "unclassified";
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

      const rawFee = row["Est. Annual Program Fee (USD)"];
      const numericFee = Number(rawFee);
      const hasValidFee = rawFee !== "" && rawFee !== null && rawFee !== undefined && Number.isFinite(numericFee);
      const feeValue = hasValidFee ? Math.max(0, numericFee) : 0;
      const isFree = hasValidFee && feeValue === 0;

      const servicesOffered = String(row["Services Offered"] ?? "").trim();
      const targetUniversities = String(row["Target US Universities"] ?? "").trim();
      const gradeFocus = String(row["Grade Focus"] ?? "").trim();
      const headquarters = String(row["Headquarters (City, State)"] ?? "").trim();
      const usRegion = String(row["US Region"] ?? "").trim();
      const website = String(row["Website"] ?? "").trim();
      const notes = String(row["Notes & Description"] ?? "").trim();
      const placementRate = Number(row["Top-Choice Placement Rate"]);

      const layer = classifyS3Layer({
        rawLayer: row["Layer"] ?? row["layer"] ?? "",
        feeValue,
        hasValidFee,
        isFree,
        mappedCategory,
        rawCategory,
        servicesOffered,
        notes,
      });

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
        estimatedCostUsd: feeValue,
        goal: servicesOffered,
        outcomes: targetUniversities,
        features: notes,
        duration: gradeFocus || "Grades 9-12",
        gradeFocus,
        headquarters,
        usRegion,
        website,
        placementRate: Number.isFinite(placementRate) ? placementRate : null,
        average_rating: this._deriveRating(placementRate),
        discount: "None",
        partner_email: "",
        checkoutType: website ? "external" : "internal",
        partnerType: rawCategory || mappedCategory,
        status: "active",
        sourceType: "s3_excel",
        // Preserve original Excel column names & values
        rawColumns: {
          ID: row["ID"],
          "Organization Name": orgName,
          Category: rawCategory,
          "Grade Focus": gradeFocus,
          "Services Offered": servicesOffered,
          "Headquarters (City, State)": headquarters,
          "US Region": usRegion,
          Website: website,
          "Target US Universities": targetUniversities,
          "Est. Annual Program Fee (USD)": rawFee,
          "Top-Choice Placement Rate": row["Top-Choice Placement Rate"],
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
};
