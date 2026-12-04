# NaaviVerse Marketplace – Phase 6.4.3: Backup ACL Verification

**Date:** 2026-12-01  
**Target Path:** `C:\Users\Dell\NaaviVerse_Backups\naavi-mock_2026-11-27T12-52-25-974Z`  
**Mode:** Read-Only Host ACL Inspection (zero permissions modified)

---

## Observed Host `icacls` & `Get-Acl` Output

- **Actual Owner:** `DESKTOP-Q8A9P23\Dell`
- **Effective ACEs:**
  - `NT AUTHORITY\SYSTEM:(I)(OI)(CI)(F)` (Inherited Full Control)
  - `BUILTIN\Administrators:(I)(OI)(CI)(F)` (Inherited Full Control)
  - `DESKTOP-Q8A9P23\Dell:(I)(OI)(CI)(F)` (Inherited Full Control)
- **Exposure Assessment:**
  - **Other Non-Admin Local Users:** Cannot read the backup (no `Users`, `Authenticated Users`, or `Everyone` ACEs exist).
  - **Inherited Permissions:** All 3 ACEs are inherited `(I)` from `C:\Users\Dell`.
- **Proposed Restriction (Pending Approval — Not Executed):**
  - Disable inheritance and grant explicit access only to `DESKTOP-Q8A9P23\Dell` and `NT AUTHORITY\SYSTEM` if `BUILTIN\Administrators` should also be excluded:
    `icacls "C:\Users\Dell\NaaviVerse_Backups" /inheritance:r /grant:r "DESKTOP-Q8A9P23\Dell:(OI)(CI)F" "NT AUTHORITY\SYSTEM:(OI)(CI)F" /T`
