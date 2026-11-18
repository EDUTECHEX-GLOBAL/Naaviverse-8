import sys
sys.path.insert(0, 'navi-agent/code')
from academic_pre_admission_engine import pre_admission_engine
from path_uniqueness_agent import path_uniqueness_agent

p = pre_admission_engine.generate_full_pathway(starting_grade=11)
repaired_rm, uniq = path_uniqueness_agent.audit_and_repair(p)
orig_ids = [s['id'] for s in p['steps']]
rep_ids = [s['id'] for s in repaired_rm['steps']]
missing = set(orig_ids) - set(rep_ids)
print("Removed step count:", len(missing))
for s in p['steps']:
    if s['id'] in missing:
        print(f"Removed: ID={s['id']} | Title='{s['title']}' | Desc='{s['description']}'")
