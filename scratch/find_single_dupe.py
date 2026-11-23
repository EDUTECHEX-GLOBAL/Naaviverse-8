import sys
sys.path.insert(0, 'navi-agent/code')
from academic_pre_admission_engine import pre_admission_engine
from path_uniqueness_agent import path_uniqueness_agent

p = pre_admission_engine.generate_full_pathway(starting_grade=11)
repaired_rm, uniq = path_uniqueness_agent.audit_and_repair(p)
for pair in uniq.historical_resolved_duplicates:
    print("Resolved pair:")
    print(" - Task A:", pair.get("task_a_title"))
    print(" - Task B:", pair.get("task_b_title"))
    print(" - Reason:", pair.get("reason"))
