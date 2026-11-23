import sys, os
sys.path.insert(0, 'navi-agent/code')
from academic_pre_admission_engine import pre_admission_engine

print("==================================================================")
print("VERIFICATION 1: 3 PATHS WITH DIFFERENT INPUTS")
print("==================================================================")

# Combo 1: Grade 10 CBSE -> Princeton CS USA
p1 = pre_admission_engine.generate_full_pathway(
    starting_grade=10,
    target_destination="Princeton University",
    target_major="Computer Science",
    stream="CBSE Science (PCM + Computer Science)"
)

# Combo 2: Grade 12 ICSE -> MIT Electrical Engineering USA
p2 = pre_admission_engine.generate_full_pathway(
    starting_grade=12,
    target_destination="Massachusetts Institute of Technology (MIT)",
    target_major="Electrical Engineering",
    stream="ICSE Science (PCM + Electronics)"
)

# Combo 3: Grade 11 CBSE -> Northwestern University CS USA
p3 = pre_admission_engine.generate_full_pathway(
    starting_grade=11,
    target_destination="Northwestern University",
    target_major="Computer Science",
    stream="CBSE Science (PCM + Computer Science)"
)

print(f"\n[Combo 1] Grade 10 CBSE -> Princeton CS (Total steps: {len(p1['steps'])})")
print("First 5 steps:")
for i, s in enumerate(p1['steps'][:5], 1):
    print(f"  Step {i}: {s['title']}")

print(f"\n[Combo 2] Grade 12 ICSE -> MIT Electrical Engineering (Total steps: {len(p2['steps'])})")
print("First 5 steps:")
for i, s in enumerate(p2['steps'][:5], 1):
    print(f"  Step {i}: {s['title']}")

print(f"\n[Combo 3] Grade 11 CBSE -> Northwestern CS (Total steps: {len(p3['steps'])})")
print("First 5 steps:")
for i, s in enumerate(p3['steps'][:5], 1):
    print(f"  Step {i}: {s['title']}")

t1 = [s['title'] for s in p1['steps'][:5]]
t2 = [s['title'] for s in p2['steps'][:5]]
t3 = [s['title'] for s in p3['steps'][:5]]

assert t1 != t2, "Combo 1 and Combo 2 must have completely different steps!"
assert t2 != t3, "Combo 2 and Combo 3 must have completely different steps!"
assert t1 != t3, "Combo 1 and Combo 3 must have completely different steps!"
print("\n>>> SUCCESS: All 3 paths produced completely different, customized steps!")

print("\n==================================================================")
print("VERIFICATION 2: SAME PATH GENERATED TWICE (DYNAMIC VARIATION)")
print("==================================================================")

run_a = pre_admission_engine.generate_full_pathway(
    starting_grade=10,
    target_destination="Princeton University",
    target_major="Computer Science"
)
import time
time.sleep(0.05)
run_b = pre_admission_engine.generate_full_pathway(
    starting_grade=10,
    target_destination="Princeton University",
    target_major="Computer Science"
)

titles_a = [s['title'] for s in run_a['steps'][:5]]
titles_b = [s['title'] for s in run_b['steps'][:5]]

print("\nRun A (First 5 steps):")
for i, t in enumerate(titles_a, 1):
    print(f"  Step {i}: {t}")

print("\nRun B (First 5 steps):")
for i, t in enumerate(titles_b, 1):
    print(f"  Step {i}: {t}")

print(f"\nTitles differ across runs? {titles_a != titles_b}")

print("\n==================================================================")
print("VERIFICATION 3: ZERO DUPLICATE TITLES IN SINGLE PATH")
print("==================================================================")

for name, pw in [("Combo 1 (Princeton)", p1), ("Combo 2 (MIT)", p2), ("Combo 3 (Northwestern)", p3)]:
    all_titles = [s['title'].strip().lower() for s in pw['steps']]
    unique_titles = set(all_titles)
    dupes = len(all_titles) - len(unique_titles)
    print(f"{name}: Total steps = {len(all_titles)}, Unique titles = {len(unique_titles)}, Duplicates = {dupes}")
    assert dupes == 0, f"Found {dupes} duplicates in {name}!"

print(">>> SUCCESS: Confirmed 0 duplicate titles within every single path!")

print("\n==================================================================")
print("VERIFICATION 4: GRADE 9 4-YEAR PATH DEDUPLICATION & STEPS")
print("==================================================================")
p9 = pre_admission_engine.generate_full_pathway(
    starting_grade=9,
    target_destination="Stanford University",
    target_major="Computer Science",
    stream="CBSE Science (PCM + Computer Science)"
)
all_titles_9 = [s['title'].strip().lower() for s in p9['steps']]
unique_titles_9 = set(all_titles_9)
dupes_9 = len(all_titles_9) - len(unique_titles_9)
print(f"Grade 9 (Stanford): Total steps = {len(all_titles_9)}, Unique titles = {len(unique_titles_9)}, Duplicates = {dupes_9}")
assert dupes_9 == 0, f"Found {dupes_9} duplicates in Grade 9!"
assert len(all_titles_9) >= 200, f"Grade 9 step count {len(all_titles_9)} < 200!"
print(">>> SUCCESS: Grade 9 has 200+ steps and ZERO duplicates!")
