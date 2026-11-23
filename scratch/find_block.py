import re

with open('navi-agent/code/academic_pre_admission_engine.py', 'r', encoding='utf-8') as f:
    content = f.read()

# Let's inspect where generate_full_pathway starts and where all_groups is assembled
start_idx = content.find("        # Common Pre-Admission Journey Elements:")
end_idx = content.find("        # Dynamically compute target step count with input entropy")

print(f"Static block from char {start_idx} to {end_idx} (length: {end_idx - start_idx})")
