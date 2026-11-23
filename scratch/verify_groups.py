import sys
sys.path.insert(0, 'scratch')
from build_dynamic_engine import synthesize_dynamic_pathway_groups

g_prince = synthesize_dynamic_pathway_groups(
    11, "Princeton University", "Computer Science", "CBSE Science",
    "Department of Computer Science at Princeton University",
    "Princeton Supplements", "Common App", "EWR", entropy_seed=42
)
g_nw = synthesize_dynamic_pathway_groups(
    11, "Northwestern University", "Computer Science", "CBSE Science",
    "McCormick School of Engineering at Northwestern University",
    "Why Northwestern", "Common App", "ORD", entropy_seed=99
)

items_p = [item for grp, stg in g_prince for item in grp]
items_nw = [item for grp, stg in g_nw for item in grp]

print(f"Total dynamic items: Princeton={len(items_p)}, Northwestern={len(items_nw)}")

t_prince = [x[0] for x in items_p]
t_nw = [x[0] for x in items_nw]

# Check uniqueness within path
print(f"Princeton unique titles: {len(set(t_prince))} / {len(t_prince)}")
print(f"Northwestern unique titles: {len(set(t_nw))} / {len(t_nw)}")

# Check difference between Princeton and Northwestern
overlap = set(t_prince).intersection(set(t_nw))
print(f"Overlap between Princeton and Northwestern: {len(overlap)}")
print("Sample Princeton titles:")
for t in t_prince[:5]:
    print(" -", t)

print("\nSample Northwestern titles:")
for t in t_nw[:5]:
    print(" -", t)
