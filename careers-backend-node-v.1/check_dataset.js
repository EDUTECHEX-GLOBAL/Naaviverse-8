require("dotenv").config();
const path = require("path");
const { s3MarketplaceService } = require("./services/S3MarketplaceService");

(async () => {
  console.log("LOCAL_MARKETPLACE_XLSX_PATH =", process.env.LOCAL_MARKETPLACE_XLSX_PATH || "(NOT SET — USING AWS S3!)");
  console.log("AWS_MARKETPLACE_FILE_KEY    =", process.env.AWS_MARKETPLACE_FILE_KEY || "(not set)");

  const { items, metadata } = await s3MarketplaceService.getMarketplaceDataset({ forceRefresh: true });
  const usa = items.filter((i) => (i.country || "").toLowerCase() === "usa");
  const india = items.filter((i) => (i.country || "").toLowerCase() === "india");
  const magoosh = items.find((i) => /magoosh/i.test(i.name));
  const testbook = items.find((i) => /testbook/i.test(i.name));

  console.log("\nLoaded Source :", metadata.bucket, "->", metadata.key);
  console.log("Total Rows    :", items.length, "| USA:", usa.length, "| India:", india.length);
  console.log("Has Magoosh   :", magoosh ? `${magoosh.name} (${magoosh.currency} ${magoosh.price}, layer=${magoosh.layer})` : "NO — OLD 1000-ROW FILE!");
  console.log("Has Testbook  :", testbook ? `${testbook.name} (${testbook.currency} ${testbook.price}, layer=${testbook.layer})` : "NO — OLD 1000-ROW FILE!");

  const summary = {};
  for (const it of india) {
    const k = `${it.category} | ${it.layer}`;
    summary[k] = (summary[k] || 0) + 1;
  }
  console.log("\nIndia breakdown (category | layer):", summary);
})();