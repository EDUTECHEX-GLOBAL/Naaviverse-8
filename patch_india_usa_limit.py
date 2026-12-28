import ast
import shutil
from pathlib import Path

ROOT = Path(".").resolve()

CTRL_PATH = ROOT / "careers-backend-node-v.1" / "controllers" / "MarketPlaceController.js"
RAG_PATH = ROOT / "careers-backend-node-v.1" / "services" / "RagMarketplaceService.js"
MAIN_PATH = ROOT / "navi-agent" / "code" / "main.py"

for p in (CTRL_PATH, RAG_PATH, MAIN_PATH):
    if not p.exists():
        raise FileNotFoundError(f"Expected file not found: {p}")


def apply_patch(path: Path, replacements: list, is_python: bool = False):
    src = path.read_text(encoding="utf-8").replace("\r\n", "\n")
    patched = src
    applied = []
    skipped = []

    for name, old, new in replacements:
        if new in patched:
            skipped.append(name)
            continue
        count = patched.count(old)
        if count != 1:
            raise RuntimeError(f"[{path.name}] Block '{name}' expected 1 match, found {count}. Aborting.")
        patched = patched.replace(old, new, 1)
        applied.append(name)

    if is_python:
        ast.parse(patched)

    if applied:
        shutil.copy2(path, path.with_suffix(path.suffix + ".bak2"))
        path.write_text(patched, encoding="utf-8", newline="\n")
        print(f"UPDATED {path.name}: applied={applied}, already_done={skipped}")
    else:
        print(f"OK      {path.name}: already up to date ({skipped})")


# 1. MarketPlaceController.js:
#    - Allow S3 Grades 9-12 prep rows through evaluateGradeAndStage
#    - Increase default limit 6 -> 12 (max 30)
#    - Interleave India + USA rows cleanly across Macro / Micro / Nano
ctrl_replacements = [
    (
        "grade10_s3_bypass",
        """function evaluateGradeAndStage(item, stepContext = {}, contentCategory = "academic") {
  const stepText = buildStepText(stepContext);
  const hay = buildCandidateText(item);""",
        """function evaluateGradeAndStage(item, stepContext = {}, contentCategory = "academic") {
  const isS3PrepRow = String(item.source || item.sourceType || "").toLowerCase().includes("s3");
  const rawGradeFocus = String(item.gradeFocus || item.duration || item.rawColumns?.["Grade Focus"] || "").toLowerCase();
  if (isS3PrepRow && contentCategory === "academic" && /grades?\\s*9|grades?\\s*10|grades?\\s*11|grades?\\s*12|high school|senior secondary/.test(rawGradeFocus)) {
    return { allowed: true, reason: null, gradeMetadataMissing: false };
  }
  const stepText = buildStepText(stepContext);
  const hay = buildCandidateText(item);""",
    ),
    (
        "default_limit_12",
        """    const limit = Math.max(1, Math.min(Number(body.limit) || 6, 20));""",
        """    const limit = Math.max(1, Math.min(Number(body.limit) || 12, 30));""",
    ),
    (
        "interleave_india_usa",
        """    if (view === "macro") {
      const s3Free = s3Rows
        .filter((r) => Number(r.price) === 0)
        .sort((a, b) => verifiedRank(b) - verifiedRank(a) || (Number(b.relevanceScore) || 0) - (Number(a.relevanceScore) || 0));
      const s3LowPaid = s3Rows
        .filter((r) => Number(r.price) !== 0)
        .sort((a, b) => verifiedRank(b) - verifiedRank(a) || usdFee(a) - usdFee(b) || (Number(b.relevanceScore) || 0) - (Number(a.relevanceScore) || 0));
      // Blend up to half Free rows with Low-Budget rows so Macro neatly shows both
      const freeS3Quota = Math.min(s3Free.length, Math.max(2, Math.ceil(limit / 2)));
      s3Rows.splice(0, s3Rows.length, ...s3Free.slice(0, freeS3Quota), ...s3LowPaid, ...s3Free.slice(freeS3Quota));
    } else if (view === "nano") {
      s3Rows.sort((a, b) =>
        verifiedRank(b) - verifiedRank(a) ||
        (Number(b.reputationScore || b.placementRate) || 0) - (Number(a.reputationScore || a.placementRate) || 0) ||
        usdFee(b) - usdFee(a)
      );
    } else {
      s3Rows.sort((a, b) =>
        verifiedRank(b) - verifiedRank(a) ||
        (Number(b.relevanceScore) || 0) - (Number(a.relevanceScore) || 0)
      );
    }""",
        """    const interleaveByCountry = (rows) => {
      const indiaList = rows.filter((r) => String(r.country || "").toLowerCase() === "india");
      const usaList = rows.filter((r) => String(r.country || "").toLowerCase() !== "india");
      if (indiaList.length === 0 || usaList.length === 0) return rows;
      const blended = [];
      const maxLen = Math.max(indiaList.length, usaList.length);
      for (let i = 0; i < maxLen; i++) {
        if (i < indiaList.length) blended.push(indiaList[i]);
        if (i < usaList.length) blended.push(usaList[i]);
      }
      return blended;
    };

    if (view === "macro") {
      const s3Free = interleaveByCountry(
        s3Rows
          .filter((r) => Number(r.price) === 0)
          .sort((a, b) => verifiedRank(b) - verifiedRank(a) || (Number(b.relevanceScore) || 0) - (Number(a.relevanceScore) || 0))
      );
      const s3LowPaid = interleaveByCountry(
        s3Rows
          .filter((r) => Number(r.price) !== 0)
          .sort((a, b) => verifiedRank(b) - verifiedRank(a) || usdFee(a) - usdFee(b) || (Number(b.relevanceScore) || 0) - (Number(a.relevanceScore) || 0))
      );
      const freeS3Quota = Math.min(s3Free.length, Math.max(2, Math.floor(limit / 3)));
      s3Rows.splice(0, s3Rows.length, ...s3Free.slice(0, freeS3Quota), ...s3LowPaid, ...s3Free.slice(freeS3Quota));
    } else if (view === "nano") {
      const sortedNano = interleaveByCountry(
        s3Rows.sort((a, b) =>
          verifiedRank(b) - verifiedRank(a) ||
          (Number(b.reputationScore || b.placementRate) || 0) - (Number(a.reputationScore || a.placementRate) || 0) ||
          usdFee(b) - usdFee(a)
        )
      );
      s3Rows.splice(0, s3Rows.length, ...sortedNano);
    } else {
      const sortedMicro = interleaveByCountry(
        s3Rows.sort((a, b) =>
          verifiedRank(b) - verifiedRank(a) ||
          (Number(b.relevanceScore) || 0) - (Number(a.relevanceScore) || 0)
        )
      );
      s3Rows.splice(0, s3Rows.length, ...sortedMicro);
    }""",
    ),
]

# 2. RagMarketplaceService.js:
#    - Keep 60 India + 60 USA candidates in topPool so neither country crowds out the other
rag_replacements = [
    (
        "balanced_top_pool",
        """    // Sort by semantic similarity; retain up to 120 top candidates PLUS any matching MongoDB items
    candidates.sort((a, b) => b.semanticSimilarity - a.semanticSimilarity);
    const topPool = candidates.slice(0, 120);""",
        """    // Sort by semantic similarity; retain balanced India + USA S3 candidates (up to 120) PLUS MongoDB items
    candidates.sort((a, b) => b.semanticSimilarity - a.semanticSimilarity);
    const indiaCands = candidates.filter((c) => c.doc.source === "s3_excel" && c.doc.metadata.country === "india");
    const nonIndiaS3Cands = candidates.filter((c) => c.doc.source === "s3_excel" && c.doc.metadata.country !== "india");
    const nonS3Cands = candidates.filter((c) => c.doc.source !== "s3_excel");
    let topPool;
    if (indiaCands.length > 0 && nonIndiaS3Cands.length > 0) {
      topPool = [
        ...indiaCands.slice(0, 60),
        ...nonIndiaS3Cands.slice(0, 60),
        ...nonS3Cands.slice(0, 30),
      ];
    } else {
      topPool = candidates.slice(0, 120);
    }""",
    ),
]

# 3. main.py:
#    - Increase default limit 6 -> 12 (max 30)
main_replacements = [
    ("py_default_limit_12", "    limit: int = 6\n):", "    limit: int = 12\n):"),
    ("py_max_limit_30", '        "limit": max(1, min(limit, 20)),', '        "limit": max(1, min(limit, 30)),'),
]

apply_patch(CTRL_PATH, ctrl_replacements)
apply_patch(RAG_PATH, rag_replacements)
apply_patch(MAIN_PATH, main_replacements, is_python=True)
print("\nALL DONE. Verify LOCAL_MARKETPLACE_XLSX_PATH points to US_India_Prep_Directory.xlsx and restart Node + FastAPI.")