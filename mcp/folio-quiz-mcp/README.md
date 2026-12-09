# Folio Quiz MCP Server

Local `stdio` MCP server that lets AI assistants inspect syllabi and push new MCQs directly into a live Folio instance over HTTPS without editing `seeds/quiz-seed.json` or rebuilding Docker.

## Setup

1. Install and build:
   ```bash
   cd mcp/folio-quiz-mcp
   npm install
   npm run build
   ```
2. Set `FOLIO_ADMIN_API_TOKEN` in your Folio VPS `.env` (`openssl rand -hex 32`) and redeploy Folio once.
3. Add to your Antigravity MCP config (`C:\Users\It's Me\.gemini\antigravity\mcp_config.json`):
   ```json
   "folio-quiz": {
     "command": "node",
     "args": ["d:/Antigravity Projects/Notes App/mcp/folio-quiz-mcp/dist/index.js"],
     "env": {
       "FOLIO_API_URL": "https://your-folio-domain",
       "FOLIO_ADMIN_API_TOKEN": "your-token-from-vps-env"
     }
   }
   ```
