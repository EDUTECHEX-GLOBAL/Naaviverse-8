with open('navi-agent/code/academic_pre_admission_engine.py', 'r', encoding='utf-8') as f:
    lines = f.readlines()

for i in range(725, 736):
    print(f'{i+1}: {lines[i].strip()[:80]}')

print('---')
for i in range(1275, 1286):
    print(f'{i+1}: {lines[i].strip()[:80]}')
