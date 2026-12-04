# NaaviVerse Marketplace – Phase 6.4.3: 46 Non-Colliding Analytics Mappings Audit

**Date:** 2026-12-01  
**Mode:** Read-Only Verification

## Summary

- **Total Non-Colliding Mappings:** `46`
- **Unique Candidate IDs:** `46`
- **Distinct Canonical Targets:** `46` (`0` repeated targets within the 46)
- **Target IDs Currently Occupied in `marketplace_analytics`:** `0`
- **Partner Email Mismatches:** `0`
- **Canonicals Shared With the 118 Collision Set:** `24` of `46` canonicals also have sibling analytics docs in the `118` preserved collision set (`marketplace_analytics_history`). Migrating the `46` causes `0` `service_id_1` collisions only because those `118` siblings remain excluded from live `marketplace_analytics` migration.

## Complete 46-Mapping Table

| # | Candidate ID | Canonical ID | Normalized Name | Target Exists? | Occupied? | Partner Match? | Shared w/ 118? | Result |
|---:|---|---|---|---|---|---|---|---|
| 1 | `6a686052639385f167af5286` | `6a685ff1639385f167af4dbe` | khan academy mentorship program | true | false | true | false | SAFE_UNIQUE_TARGET |
| 2 | `6a686052639385f167af5287` | `6a685ff1639385f167af4dbf` | coursera mentorship program for data science | true | false | true | false | SAFE_UNIQUE_TARGET |
| 3 | `6a686052639385f167af5288` | `6a685ff1639385f167af4dc0` | university of michigan online mentorship program | true | false | true | false | SAFE_UNIQUE_TARGET |
| 4 | `6a686052639385f167af5289` | `6a685ff1639385f167af4dc1` | data science mentorship program by edx | true | false | true | false | SAFE_UNIQUE_TARGET |
| 5 | `6a686052639385f167af528a` | `6a685ff1639385f167af4dc2` | grade 10 to master s mentorship program by mit | true | false | true | false | SAFE_UNIQUE_TARGET |
| 6 | `6a686052639385f167af528b` | `6a685ff1639385f167af4dc3` | crash course ap physics | true | false | true | false | SAFE_UNIQUE_TARGET |
| 7 | `6a686052639385f167af528c` | `6a685ff1639385f167af4dc4` | khan academy computer programming | true | false | true | false | SAFE_UNIQUE_TARGET |
| 8 | `6a686052639385f167af528d` | `6a685ff1639385f167af4dc5` | coursera data science specialization | true | false | true | false | SAFE_UNIQUE_TARGET |
| 9 | `6a686052639385f167af5298` | `6a685ff1639385f167af4dd0` | coursera data science specialization | true | false | true | false | SAFE_UNIQUE_TARGET |
| 10 | `6a686052639385f167af528e` | `6a685ff1639385f167af4dc6` | edx data science essentials | true | false | true | false | SAFE_UNIQUE_TARGET |
| 11 | `6a686052639385f167af528f` | `6a685ff1639385f167af4dc7` | datacamp data science with python | true | false | true | false | SAFE_UNIQUE_TARGET |
| 12 | `6a686052639385f167af5290` | `6a685ff1639385f167af4dc8` | university of california berkeley data science specialization | true | false | true | false | SAFE_UNIQUE_TARGET |
| 13 | `6a686052639385f167af5291` | `6a685ff1639385f167af4dc9` | coursera data science specialization by johns hopkins university | true | false | true | false | SAFE_UNIQUE_TARGET |
| 14 | `6a686052639385f167af5292` | `6a685ff1639385f167af4dca` | university of michigan data science bootcamp | true | false | true | false | SAFE_UNIQUE_TARGET |
| 15 | `6a686052639385f167af5293` | `6a685ff1639385f167af4dcb` | edx data science essentials by microsoft | true | false | true | false | SAFE_UNIQUE_TARGET |
| 16 | `6a686052639385f167af5294` | `6a685ff1639385f167af4dcc` | harvard university data science course | true | false | true | false | SAFE_UNIQUE_TARGET |
| 17 | `6a686052639385f167af5295` | `6a685ff1639385f167af4dcd` | khan academy official sat prep course | true | false | true | false | SAFE_UNIQUE_TARGET |
| 18 | `6a686052639385f167af5296` | `6a685ff1639385f167af4dce` | magoosh official sat practice tests | true | false | true | false | SAFE_UNIQUE_TARGET |
| 19 | `6a686052639385f167af5297` | `6a685ff1639385f167af4dcf` | mit opencourseware mathematics | true | false | true | false | SAFE_UNIQUE_TARGET |
| 20 | `6a686052639385f167af5299` | `6a685ff1639385f167af4dd1` | edx data science micromasters | true | false | true | false | SAFE_UNIQUE_TARGET |
| 21 | `6a686052639385f167af529a` | `6a685ff1639385f167af4dd2` | sat group coaching session | true | false | true | true | SAFE_UNIQUE_TARGET |
| 22 | `6a686052639385f167af529b` | `6a685ff1639385f167af4dd3` | advanced subject tutoring | true | false | true | true | SAFE_UNIQUE_TARGET |
| 23 | `6a686052639385f167af529c` | `6a685ff1639385f167af4dd4` | coursera ap computer science | true | false | true | true | SAFE_UNIQUE_TARGET |
| 24 | `6a686052639385f167af529d` | `6a685ff1639385f167af4dd5` | princeton review advanced prep | true | false | true | true | SAFE_UNIQUE_TARGET |
| 25 | `6a686052639385f167af529e` | `6a685ff1639385f167af4dd6` | iit hyderabad foundation program | true | false | true | true | SAFE_UNIQUE_TARGET |
| 26 | `6a686052639385f167af529f` | `6a685ff1639385f167af4dd7` | bits pilani online certification | true | false | true | true | SAFE_UNIQUE_TARGET |
| 27 | `6a686052639385f167af52a0` | `6a685ff1639385f167af4dd8` | high school science journal subscription | true | false | true | true | SAFE_UNIQUE_TARGET |
| 28 | `6a686052639385f167af52a1` | `6a685ff1639385f167af4dd9` | o reilly student annual book set | true | false | true | true | SAFE_UNIQUE_TARGET |
| 29 | `6a686052639385f167af52a2` | `6a685ff1639385f167af4dda` | naaviverse academic counsel review | true | false | true | true | SAFE_UNIQUE_TARGET |
| 30 | `6a686052639385f167af52a3` | `6a685ff1639385f167af4ddb` | elite test prep coaching | true | false | true | true | SAFE_UNIQUE_TARGET |
| 31 | `6a686052639385f167af52a4` | `6a685ff1639385f167af4ddc` | naaviverse expert review plan | true | false | true | true | SAFE_UNIQUE_TARGET |
| 32 | `6a686052639385f167af52a5` | `6a685ff1639385f167af4ddd` | prepscholar elite prep plan | true | false | true | true | SAFE_UNIQUE_TARGET |
| 33 | `6a686052639385f167af52a6` | `6a685ff1639385f167af4dde` | ivy league admissions summit | true | false | true | true | SAFE_UNIQUE_TARGET |
| 34 | `6a686052639385f167af52a7` | `6a685ff1639385f167af4ddf` | columbia high school summer program | true | false | true | true | SAFE_UNIQUE_TARGET |
| 35 | `6a686052639385f167af52a8` | `6a685ff1639385f167af4de0` | academic excellence newsletter | true | false | true | true | SAFE_UNIQUE_TARGET |
| 36 | `6a686052639385f167af52a9` | `6a685ff1639385f167af4de1` | ieee spectrum student subscription | true | false | true | true | SAFE_UNIQUE_TARGET |
| 37 | `6a6861ec639385f167af5f76` | `6a685ff1639385f167af4de2` | peer cohort study group | true | false | true | true | SAFE_UNIQUE_TARGET |
| 38 | `6a6861ec639385f167af5f77` | `6a685ff1639385f167af4de3` | university admissions q a circle | true | false | true | true | SAFE_UNIQUE_TARGET |
| 39 | `6a6861ec639385f167af5f78` | `6a685ff1639385f167af4de4` | khan academy standardized test prep | true | false | true | true | SAFE_UNIQUE_TARGET |
| 40 | `6a6861ec639385f167af5f79` | `6a685ff1639385f167af4de5` | albert io ap practice modules | true | false | true | true | SAFE_UNIQUE_TARGET |
| 41 | `6a6861ec639385f167af5f7a` | `6a685ff1639385f167af4de6` | mit opencourseware calculus | true | false | true | true | SAFE_UNIQUE_TARGET |
| 42 | `6a6861ec639385f167af5f7b` | `6a685ff1639385f167af4de7` | stanford online free high school seminars | true | false | true | true | SAFE_UNIQUE_TARGET |
| 43 | `6a6861ec639385f167af5f7c` | `6a685ff1639385f167af4de8` | college board official sat study guide | true | false | true | true | SAFE_UNIQUE_TARGET |
| 44 | `6a6861ec639385f167af5f7d` | `6a685ff1639385f167af4de9` | academic excellence open access library | true | false | true | true | SAFE_UNIQUE_TARGET |
| 45 | `6aa00077152bea4239f6347d` | `6aa00077152bea4239f63474` | edx micromasters in data science | true | false | true | false | SAFE_UNIQUE_TARGET |
| 46 | `6aa00077152bea4239f6347e` | `6aa00077152bea4239f63475` | mit ocw 6 00 introduction to computer science and programming in python | true | false | true | false | SAFE_UNIQUE_TARGET |
