import ast
import shutil
from pathlib import Path

main_path = Path("main.py")
src = main_path.read_text(encoding="utf-8")

replacements = [
    (
        '    resolved_view = (view or ("macro" if budget_tier in ("free",) else ("nano" if budget_tier == "premium" else "micro"))).lower().strip()\n'
        '    resolved_budget = budget_tier if view is None else ("free" if resolved_view == "macro" else ("low_cost" if resolved_view == "micro" else "premium"))',
        '    resolved_view = (view or ("macro" if budget_tier in ("free",) else ("nano" if budget_tier == "premium" else "micro"))).lower().strip()\n'
        '    resolved_budget = (\n'
        '        budget_tier\n'
        '        if (view is None and budget_tier != "standard")\n'
        '        else ("free_and_low" if resolved_view == "macro" else ("medium" if resolved_view == "micro" else "premium"))\n'
        '    )',
    ),
    (
        '        "goal": goal or act.get("goal") or (doc or {}).get("goal") or "",',
        '        "goal": goal or act.get("goal") or (doc or {}).get("target_goal") or (doc or {}).get("goal") or "",',
    ),
    (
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
        '        enriched_recs.append(item)',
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
        '        enriched_recs.append(item)',
    ),
]

patched = src
for idx, (old, new) in enumerate(replacements, 1):
    count = patched.count(old)
    if count != 1:
        raise RuntimeError(f"Block {idx} expected 1 match, found {count}. No changes written.")
    patched = patched.replace(old, new, 1)

ast.parse(patched)
shutil.copy2(main_path, "main.py.bak")
main_path.write_text(patched, encoding="utf-8", newline="\n")
print("SUCCESS: main.py updated cleanly (backup saved to main.py.bak, syntax verified).")