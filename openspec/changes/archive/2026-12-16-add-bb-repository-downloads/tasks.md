## 1. Verify the API

- [x] 1.1 Confirm the four Downloads endpoints from the Bitbucket API spec
- [x] 1.2 Run list and get with an API token against a public repository
- [ ] 1.3 Run upload and delete against a real repository (blocked: the sandbox workspace is on the Free plan, which answers 402)

## 2. Implementation

- [x] 2.1 Add the download type and `bitbucket/lib/downloads.ts` (`selectDownloads`, `planUploads`)
- [x] 2.2 Add `bbUpload`, and `listDownloads`, `downloadUrl`, `uploadDownload` and `deleteDownload` to the client
- [x] 2.3 Add `formatDownloadList` and `formatDownloadsReport`
- [x] 2.4 Add `downloads <list|get|upload|delete>` to the handler, with strict argument rules and the 402 message

## 3. Tests and docs

- [x] 3.1 Unit tests for the downloads module, the upload request, the client, the formatters and the handler
- [x] 3.2 Update the `af bitbucket` help text, `README.md` and `CLAUDE.md`
- [x] 3.3 Run tests, lint, format check and spell check
