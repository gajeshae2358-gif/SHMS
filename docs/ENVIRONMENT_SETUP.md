# Environment Setup Guide
**AI-Powered Smart Health Monitoring System**
**Document ID:** DOC-ENV-001

---

## 1. Prerequisites

- **Runtimes:**
  - Python 3.12+ (Python 3.13 tested)
  - Node.js 18+ (Node.js 22 tested)
  - npm 10+
  - Docker & Docker Compose (optional for local multi-container stack)
- **Database / Cache (Local Development):**
  - PostgreSQL 16+ or SQLite with foreign key enforcement (configured for rapid local execution)
  - Redis 7+ (or local mock queue for standalone test runs)

---

## 2. Quickstart Execution (Autonomous & Local Mode)

### 2.1 Backend API Server
```bash
# Navigate to backend service
cd services/api

# Create & activate Python virtual environment
python -m venv venv
# On Windows:
.\venv\Scripts\Activate.ps1
# On macOS/Linux:
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Run migrations & seed baseline data (clinical rules, metric catalog, test accounts)
python -m src.scripts.seed

# Start FastAPI development server
uvicorn src.main:app --host 0.0.0.0 --port 8000 --reload
```
Interactive OpenAPI documentation will be accessible at: `http://localhost:8000/docs`

### 2.2 Web Application (Next.js)
```bash
# Navigate to web application
cd apps/web

# Install packages
npm install

# Run Next.js development server
npm run dev
```
Web application dashboard will be accessible at: `http://localhost:3000`

### 2.3 Mobile Application (React Native)
```bash
# Navigate to mobile app
cd apps/mobile

# Install packages
npm install

# Start Metro Bundler
npm start
```

---

## 3. Environment Variables (`.env`)

Copy `.env.example` in root or respective apps/services:
```env
# Application
ENVIRONMENT=development
LOG_LEVEL=INFO
SECRET_KEY=dev-secret-key-change-in-production-must-be-32-chars!

# Database
DATABASE_URL=sqlite+aiosqlite:///./health_system.db
# For PostgreSQL: postgresql+asyncpg://postgres:postgres@localhost:5432/smart_health

# Redis
REDIS_URL=redis://localhost:6379/0

# AI Provider Configuration (Optional for mock fallback)
LLM_PROVIDER=mock
LLM_API_KEY=
VISION_PROVIDER=mock

# Speech & Notifications
SMS_PROVIDER=mock
PUSH_PROVIDER=mock
```

