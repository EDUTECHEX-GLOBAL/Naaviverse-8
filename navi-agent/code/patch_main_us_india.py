import ast
import shutil
from pathlib import Path

main_path = Path("main.py")
if not main_path.exists():
    raise FileNotFoundError("main.py not found in the current directory. Run this inside navi-agent/code/.")

src = main_path.read_text(encoding="utf-8")
patched = src.replace("\r\n", "\n")

B1_OLD = (
    '    resolved_view = (view or ("macro" if budget_tier in ("free",) else ("nano" if budget_tier == "premium" else "micro"))).lower().strip()\n'
    '    resolved_budget = budget_tier if view is None else ("free" if resolved_view == "macro" else ("low_cost" if resolved_view == "micro" else "premium"))'
)
B1_NEW = (
    '    resolved_view = (view or ("macro" if budget_tier in ("free",) else ("nano" if budget_tier == "premium" else "micro"))).lower().strip()\n'
    '    resolved_budget = (\n'
    '        budget_tier\n'
    '        if (view is None and budget_tier != "standard")\n'
    '        else ("free_and_low" if resolved_view == "macro" else ("medium" if resolved_view == "micro" else "premium"))\n'
    '    )'
)

B2_OLD = '        "goal": goal or act.get("goal") or (doc or {}).get("goal") or "",'
B2_NEW = '        "goal": goal or act.get("goal") or (doc or {}).get("target_goal") or (doc or {}).get("goal") or "",'

B3_OLD_ORIG = (
    '    enriched_recs = []\n'
    '    for r in raw_recs:\n'
    '        if not isinstance(r, dict):\n'
    '            continue\n'
    '        item = dict(r)\n'
    '        item["id"] = item.get("resourceId") or item.get("id")\n'
    '        item["name"] = item.get("name") or item.get("title") or "Marketplace Resource"\n'
    '        item["provider"] = item.get("providerName") or item.get("provider") or None\n'
    '        raw_url = item.get("url")\n'
    '        item["url"] = raw_url if (isinstance(raw_url, str) and raw_url.startswith(("http://", "https://"))) else None\n'
    '        item["source_url"] = item["url"]\n'
    '        item["cost_display"] = item.get("costDisplay") or ("Free" if item.get("price") == 0 else (f"{item.get(\'currency\', \'INR\')} {item.get(\'price\')}" if item.get("price") is not None else "Price unavailable"))\n'
    '        item["why"] = " ".join(item.get("whyRecommended") or []) if isinstance(item.get("whyRecommended"), list) else (item.get("why") or "")\n'
    '        item["why_recommended"] = item["why"]\n'
    '        item["category"] = item.get("partnerCategory") or item.get("category") or "resource"\n'
    '        item["source_type"] = item.get("source_type") or "dataset"\n'
    '        item["dataset_source"] = item.get("dataset_source")\n'
    '        item["verified"] = bool(item.get("verified", False))\n'
    '        enriched_recs.append(item)'
)

B3_OLD_V1 = (
    '    enriched_recs = []\n'
    '    for r in raw_recs:\n'
    '        if not isinstance(r, dict):\n'
    '            continue\n'
    '        item = dict(r)\n'
    '        item["id"] = item.get("resourceId") or item.get("id")\n'
    '        item["name"] = item.get("name") or item.get("title") or "Marketplace Resource"\n'
    '        item["provider"] = item.get("providerName") or item.get("provider") or item["name"]\n'
    '        raw_url = item.get("url") or item.get("website")\n'
    '        item["url"] = raw_url if (isinstance(raw_url, str) and raw_url.startswith(("http://", "https://"))) else None\n'
    '        item["source_url"] = item["url"]\n\n'
    '        price_val = item.get("price")\n'
    '        currency = item.get("currency") or ("USD" if item.get("dataset_source") == "s3" else None)\n'
    '        if price_val == 0:\n'
    '            item["cost_display"] = "Free"\n'
    '        elif isinstance(price_val, (int, float)) and currency == "USD":\n'
    '            item["cost_display"] = f"${price_val:,.0f}/yr"\n'
    '        elif item.get("costDisplay"):\n'
    '            item["cost_display"] = item["costDisplay"]\n'
    '        elif isinstance(price_val, (int, float)) and currency:\n'
    '            item["cost_display"] = f"{currency} {price_val:,.0f}"\n'
    '        else:\n'
    '            item["cost_display"] = "Price unavailable"\n\n'
    '        item["why"] = " ".join(item.get("whyRecommended") or []) if isinstance(item.get("whyRecommended"), list) else (item.get("why") or item.get("description") or "")\n'
    '        item["why_recommended"] = item["why"]\n'
    '        item["category"] = item.get("partnerCategory") or item.get("category") or "resource"\n'
    '        item["tier_label"] = item.get("tierLabel")\n'
    '        item["placement_rate"] = item.get("placementRate")\n'
    '        item["target_universities"] = item.get("targetUniversities")\n'
    '        item["headquarters"] = item.get("headquarters")\n'
    '        item["source_type"] = item.get("source_type") or "unknown"\n'
    '        item["dataset_source"] = item.get("dataset_source")\n'
    '        item["verified"] = bool(item.get("verified", item.get("dataset_source") == "s3"))\n'
    '        enriched_recs.append(item)'
)

B3_NEW = (
    '    enriched_recs = []\n'
    '    for r in raw_recs:\n'
    '        if not isinstance(r, dict):\n'
    '            continue\n'
    '        item = dict(r)\n'
    '        item["id"] = item.get("resourceId") or item.get("id")\n'
    '        item["name"] = item.get("name") or item.get("title") or "Marketplace Resource"\n'
    '        item["provider"] = item.get("providerName") or item.get("provider") or item["name"]\n'
    '        raw_url = item.get("url") or item.get("website")\n'
    '        item["url"] = raw_url if (isinstance(raw_url, str) and raw_url.startswith(("http://", "https://"))) else None\n'
    '        item["source_url"] = item["url"]\n\n'
    '        price_val = item.get("price")\n'
    '        currency = item.get("currency") or ("INR" if str(item.get("country") or "").lower() == "india" else ("USD" if item.get("dataset_source") == "s3" else None))\n'
    '        if price_val == 0:\n'
    '            item["cost_display"] = "Free"\n'
    '        elif isinstance(price_val, (int, float)) and currency == "USD":\n'
    '            item["cost_display"] = f"${price_val:,.0f}/yr"\n'
    '        elif isinstance(price_val, (int, float)) and currency == "INR":\n'
    '            item["cost_display"] = f"₹{price_val:,.0f}/yr"\n'
    '        elif item.get("costDisplay"):\n'
    '            item["cost_display"] = item["costDisplay"]\n'
    '        elif isinstance(price_val, (int, float)) and currency:\n'
    '            item["cost_display"] = f"{currency} {price_val:,.0f}"\n'
    '        else:\n'
    '            item["cost_display"] = "Price unavailable"\n\n'
    '        item["why"] = " ".join(item.get("whyRecommended") or []) if isinstance(item.get("whyRecommended"), list) else (item.get("why") or item.get("description") or "")\n'
    '        item["why_recommended"] = item["why"]\n'
    '        item["category"] = item.get("partnerCategory") or item.get("category") or "resource"\n'
    '        item["country"] = item.get("country")\n'
    '        item["region"] = item.get("region")\n'
    '        item["accreditation"] = item.get("accreditation")\n'
    '        item["is_verified_provider"] = bool(item.get("isVerifiedProvider", False))\n'
    '        item["tier_label"] = item.get("tierLabel")\n'
    '        item["placement_rate"] = item.get("placementRate")\n'
    '        item["target_universities"] = item.get("targetUniversities")\n'
    '        item["headquarters"] = item.get("headquarters")\n'
    '        item["source_type"] = item.get("source_type") or "unknown"\n'
    '        item["dataset_source"] = item.get("dataset_source")\n'
    '        item["verified"] = bool(item.get("verified", item.get("dataset_source") == "s3"))\n'
    '        enriched_recs.append(item)'
)

blocks = [
    ("resolved_budget", [B1_OLD], B1_NEW),
    ("goal_payload", [B2_OLD], B2_NEW),
    ("enrichment_loop", [B3_OLD_ORIG, B3_OLD_V1], B3_NEW),
]

changed = []
already_done = []

for name, olds, new in blocks:
    if new in patched:
        already_done.append(name)
        continue
    applied = False
    for old in olds:
        if patched.count(old) == 1:
            patched = patched.replace(old, new, 1)
            changed.append(name)
            applied = True
            break
    if not applied:
        raise RuntimeError(f"Block '{name}' did not match uniquely. No changes written.")

ast.parse(patched)

if changed:
    shutil.copy2(main_path, "main.py.bak")
    main_path.write_text(patched, encoding="utf-8", newline="\n")
    print(f"SUCCESS: Patched {changed} (already up-to-date: {already_done}). Backup saved to main.py.bak.")
else:
    print("main.py is already up to date for US_India_Prep_Directory.xlsx.")