import random, hashlib, time, re

def check_counts():
    math_count = 16
    phys_count = 18
    chem_count = 15
    cs_count = 18
    eng_count = 8
    curr_yr = math_count + phys_count + chem_count + cs_count + eng_count # 75 items per year
    
    admin_items = 12 + 10 + 24 + 12 + 6 + 4 + 8 # 76 items
    total_g11 = curr_yr * 2 + admin_items
    print(f"Total Grade 11 pool size: {total_g11}") # 226 items!

check_counts()
