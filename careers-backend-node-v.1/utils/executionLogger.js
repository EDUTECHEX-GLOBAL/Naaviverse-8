/**
 * Structured, privacy-safe terminal execution logger for Node.js Marketplace & S3 events.
 * Logging errors are strictly caught so they never interrupt application logic.
 */

function ts() {
  return new Date().toISOString();
}

function logS3DatasetStart({ requestId = "s3_op", bucket, fileKey, operation = "Fetching dataset" }) {
  try {
    console.log(
      [
        `\n[${ts()}] [S3 DATASET] (Request ID: ${requestId})`,
        `Bucket: ${bucket || "unconfigured"}`,
        `File: ${fileKey || "unconfigured"}`,
        `Operation: ${operation}`,
        `Status: Started`,
      ].join("\n")
    );
  } catch (_) {}
}

function logS3DatasetResult({
  requestId = "s3_op",
  bucket,
  fileKey,
  status = "Success",
  recordsLoaded = 0,
  cacheHit = false,
  revalidated = false,
  durationMs = 0,
  etag = null,
  datasetVersion = null,
  retries = 0,
  error = null,
}) {
  try {
    const cacheLabel = cacheHit ? (revalidated ? "Hit (Revalidated via ETag)" : "Hit") : "Miss";
    const lines = [
      `[${ts()}] [S3 DATASET] (Request ID: ${requestId})`,
      `Bucket: ${bucket || "unconfigured"}`,
      `File: ${fileKey || "unconfigured"}`,
      `Status: ${status}`,
      `Records Loaded: ${recordsLoaded}`,
      `Cache: ${cacheLabel}`,
      `Download Duration: ${Math.round(durationMs)} ms`,
      `Version/ETag: ${datasetVersion || etag || "N/A"}`,
      `Retries: ${retries}`,
    ];
    if (error) {
      lines.push(`Error: ${String(error).slice(0, 200)}`);
    }
    console.log(lines.join("\n"));
  } catch (_) {}
}

module.exports = {
  logS3DatasetStart,
  logS3DatasetResult,
};
