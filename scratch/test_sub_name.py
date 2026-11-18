import sys
sys.path.insert(0, 'navi-agent/code')
from academic_pre_admission_engine import pre_admission_engine
from path_uniqueness_agent import path_uniqueness_agent
from observer_agent import observer_agent

p9 = pre_admission_engine.generate_full_pathway(starting_grade=9)
all_titles_9 = " ".join([s["title"].lower() for s in p9["steps"]])
print("Is 'mathematics' in Grade 9 titles?", "mathematics" in all_titles_9)

p11 = pre_admission_engine.generate_full_pathway(starting_grade=11)
repaired_rm, uniq = path_uniqueness_agent.audit_and_repair(p11)
print(f"P11 steps: {len(p11['steps'])}, Repaired: {len(repaired_rm['steps'])}")
obs = observer_agent.observe(roadmap=p11, current_position="Grade 11 CBSE", target_goal="Bachelor in CS at UC Irvine")
print(f"Observer score: {obs.get('overall_quality_score')}")
