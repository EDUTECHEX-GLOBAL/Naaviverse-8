import re, sys

with open('scratch/build_dynamic_engine.py', 'r', encoding='utf-8') as f:
    dyn_func_code = f.read()

# Make it a classmethod of PreAdmissionPathwayEngine
dyn_method_lines = []
for line in dyn_func_code.splitlines():
    if line.startswith("def synthesize_dynamic_pathway_groups("):
        dyn_method_lines.append("    @classmethod")
        dyn_method_lines.append("    def _synthesize_dynamic_pathway_groups(")
        dyn_method_lines.append("        cls,")
    elif line.startswith("print("):
        continue
    else:
        dyn_method_lines.append("    " + line)

dyn_method_str = "\n".join(dyn_method_lines) + "\n\n"

with open('navi-agent/code/academic_pre_admission_engine.py', 'r', encoding='utf-8') as f:
    content = f.read()

insert_point = "    @classmethod\n    def generate_full_pathway("
if insert_point not in content:
    print("ERROR: insert_point not found!")
    sys.exit(1)

content = content.replace(insert_point, dyn_method_str + insert_point, 1)

marker_start = "        # Common Pre-Admission Journey Elements:\n        # Phase 1: Student Profile and Academic Assessment"
marker_end = "        # Dynamically compute target step count with input entropy"

if marker_start not in content or marker_end not in content:
    print("ERROR: markers not found!")
    sys.exit(1)

dynamic_call = '''        # Dynamically synthesize tailored activities across all 9 pre-admission phases (zero hardcoded static lists)
        all_groups = cls._synthesize_dynamic_pathway_groups(
            starting_grade=starting_grade,
            target_destination=target_destination,
            target_major=target_major,
            stream=stream,
            dept_name=dept_name,
            supp_name=supp_name,
            app_system=app_system,
            flight_dest=flight_dest,
            profile=profile,
            route_type=route_type
        )
'''

idx1 = content.find(marker_start)
idx2 = content.find(marker_end)

new_content = content[:idx1] + dynamic_call + "\n" + content[idx2:]

with open('navi-agent/code/academic_pre_admission_engine.py', 'w', encoding='utf-8') as f:
    f.write(new_content)

print("SUCCESS: Inserted _synthesize_dynamic_pathway_groups and removed static block.")
