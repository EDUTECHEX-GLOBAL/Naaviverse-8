import sys
sys.path.insert(0, 'navi-agent/code')
from academic_pre_admission_engine import pre_admission_engine, compute_dynamic_readiness_score
from observer_agent import observer_agent
from path_uniqueness_agent import path_uniqueness_agent

print("==================================================================")
print("1. RUN A: Grade 10 -> Michigan State University CS")
print("==================================================================")
p_msu_1 = pre_admission_engine.generate_full_pathway(
    starting_grade=10,
    target_destination="Michigan State University",
    target_major="Computer Science"
)
r_msu_1, label_msu_1 = compute_dynamic_readiness_score(10, "Michigan State University")

print(f"Total steps: {len(p_msu_1['steps'])}")
print(f"Readiness score: {r_msu_1} ({label_msu_1})")
print("Step 1 Title:", p_msu_1['steps'][0]['title'])
print("Step 1 Desc:", p_msu_1['steps'][0]['description'])
print("Step 2 Title:", p_msu_1['steps'][1]['title'])
print("Step 2 Desc:", p_msu_1['steps'][1]['description'])

print("\n==================================================================")
print("2. RUN B: Grade 11 -> University of Colorado Boulder CS")
print("==================================================================")
import time
time.sleep(0.05)
p_cu = pre_admission_engine.generate_full_pathway(
    starting_grade=11,
    target_destination="University of Colorado Boulder",
    target_major="Computer Science"
)
r_cu, label_cu = compute_dynamic_readiness_score(11, "University of Colorado Boulder")

print(f"Total steps: {len(p_cu['steps'])}")
print(f"Readiness score: {r_cu} ({label_cu})")
print("Step 1 Title:", p_cu['steps'][0]['title'])
print("Step 1 Desc:", p_cu['steps'][0]['description'])
print("Step 2 Title:", p_cu['steps'][1]['title'])
print("Step 2 Desc:", p_cu['steps'][1]['description'])

print("\n==================================================================")
print("3. RUN C: Grade 10 -> Michigan State University CS (Second Generation)")
print("==================================================================")
time.sleep(0.05)
p_msu_2 = pre_admission_engine.generate_full_pathway(
    starting_grade=10,
    target_destination="Michigan State University",
    target_major="Computer Science"
)

print(f"Total steps: {len(p_msu_2['steps'])}")
print("Step 1 Title:", p_msu_2['steps'][0]['title'])
print("Step 1 Desc:", p_msu_2['steps'][0]['description'])

print("\n==================================================================")
print("4. COMPARISON AND UNIQUENESS VERIFICATIONS")
print("==================================================================")
print(f"Step counts: MSU Run 1={len(p_msu_1['steps'])}, CU={len(p_cu['steps'])}, MSU Run 2={len(p_msu_2['steps'])}")
assert len(p_msu_1['steps']) >= 200, "Must be >= 200 steps!"
assert len(p_cu['steps']) >= 200, "Must be >= 200 steps!"
assert len(p_msu_2['steps']) >= 200, "Must be >= 200 steps!"

print(f"Step 1 Descs differ between MSU and CU? {p_msu_1['steps'][0]['description'] != p_cu['steps'][0]['description']}")
print(f"Readiness scores: MSU={r_msu_1}, CU={r_cu}")

# Uniqueness & Auto-Healing Audit on CU Boulder
print("\nAuditing CU Boulder pathway with Uniqueness Agent...")
repaired_cu, u_rep = path_uniqueness_agent.audit_and_repair(p_cu)
print(f"Uniqueness Status: {u_rep.status_label}")
print(f"Confirmed duplicates: {u_rep.confirmed_duplicates_detected}")
print(f"Unresolved candidate pairs: {u_rep.unresolved_candidate_pairs}")
print(f"Candidate pairs count: {len(u_rep.candidate_pairs)}")
assert u_rep.unresolved_candidate_pairs == 0, "Must have zero unresolved candidate pairs!"

# Observer Agent Evaluation
print("\nAuditing with Observer Agent...")
obs_eval = observer_agent.observe(
    roadmap=p_cu,
    current_position="Grade 11 CBSE",
    target_goal="Bachelor's Computer Science University of Colorado Boulder"
)
obs_score = obs_eval.get("overall_quality_score")
print(f"Observer Agent AI Score: {obs_score}/100 ({obs_eval.get('status_label')})")
assert 90 <= obs_score <= 98, f"Score {obs_score} should be in realistic high-quality band (90-98)!"
assert obs_score != 100, f"Score {obs_score} should not be artificial flat 100!"

print("\n>>> ALL CHECKS PASSED WITH ZERO ERRORS!")
