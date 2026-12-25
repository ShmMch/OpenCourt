# Changelog

## Unreleased
### Added
- Member accounts with Google login, approval, roles, suspension and self-deletion (off until configured)
- Administration area: members, notes, CSV export, audit log
- Cloudflare Worker with development, staging and production environments
- Build script that packages the existing site without changing it
- Demo sign-up service for staging and tests
- Hebrew 404 page and security headers (Cloudflare only)
- Unit, API and browser tests, run by GitHub Actions
- Project documentation

### Changed
- Requirements: three participation tracks (fixed 16, flexible 8, single entry) planned for Phase 3
- Requirements: messaging means one-way management messages; chat between members was removed from the plan
- The AI update workflow ignores `platform/` and Markdown files, so requests stay small and it cannot edit platform code
