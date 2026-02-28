# FS-Lite Web UI

## Status

🚧 **Under Development** — Directory initialized, implementation pending.

## Planned Features

### Dashboard
- Real-time cluster status visualization
- Node health indicators with latency/capacity metrics
- Storage usage charts

### File Manager
- Drag-and-drop file upload with progress tracking
- File browser with search and filtering
- Thumbnail previews for supported formats
- Bulk operations (download, delete)

### File Details
- Detailed metadata view (EC params, encryption, Merkle root)
- Fragment distribution map across nodes
- Download history and access stats

### Admin Panel
- Node management (add/remove/configure)
- System logs and event viewer
- Performance metrics and analytics

## Technology Stack (Proposed)

### Frontend
- **Framework**: React 18 or Vue 3
- **UI Library**: Material-UI, shadcn/ui, or Tailwind CSS
- **State Management**: Zustand or Pinia
- **API Client**: Axios or fetch with React Query/TanStack Query
- **Charts**: Recharts or Chart.js
- **File Upload**: react-dropzone or vue-dropzone

### Backend Integration
- FastAPI serves static files from `ui/dist/`
- REST API endpoints already available at `/cluster`, `/upload`, `/download`, etc.
- WebSocket endpoint (future) for real-time cluster updates

### Build Tool
- Vite for fast development and optimized builds

## Directory Structure (Planned)

```
ui/
├── public/              # Static assets (favicon, etc.)
├── src/
│   ├── assets/          # Images, fonts, styles
│   ├── components/      # Reusable React/Vue components
│   ├── pages/           # Route-level components
│   │   ├── Dashboard.tsx
│   │   ├── FileManager.tsx
│   │   ├── FileDetails.tsx
│   │   └── Admin.tsx
│   ├── services/        # API client wrappers
│   │   └── api.ts
│   ├── hooks/           # Custom React hooks
│   ├── store/           # State management
│   ├── utils/           # Helper functions
│   ├── App.tsx          # Root component
│   └── main.tsx         # Entry point
├── package.json
├── tsconfig.json
├── vite.config.ts
└── README.md
```

## Development Workflow

1. Initialize project:
   ```bash
   npm create vite@latest . -- --template react-ts
   npm install
   ```

2. Install UI dependencies:
   ```bash
   npm install @tanstack/react-query axios recharts
   npm install -D @types/node
   ```

3. Configure API base URL via environment variable:
   ```bash
   VITE_API_URL=http://localhost:9000
   ```

4. Development server:
   ```bash
   npm run dev
   ```

5. Production build:
   ```bash
   npm run build
   # Output: dist/
   ```

6. Serve from FastAPI (add to controller/main.py):
   ```python
   from fastapi.staticfiles import StaticFiles
   
   app.mount("/", StaticFiles(directory="ui/dist", html=True), name="ui")
   ```

## API Endpoints (Available)

- `GET /cluster` — Cluster status with node health
- `POST /upload` — File upload (multipart/form-data)
- `GET /download/{file_id}` — File download (streaming)
- `GET /files` — List all files
- `GET /files/{file_id}` — File metadata
- `DELETE /files/{file_id}` — Delete file

## Next Steps

1. Choose frontend framework (React vs Vue)
2. Initialize project with Vite
3. Set up routing and layout
4. Implement dashboard with cluster status
5. Build file upload component with drag-drop
6. Create file browser with list/grid views
7. Add file details modal
8. Implement search and filtering
9. Add authentication (JWT tokens)
10. Deploy and integrate with controller

## Notes

- UI will be served from the same FastAPI app on port 9000
- API calls go to `/api/*` endpoints (or configure CORS for dev mode)
- Real-time updates via polling (WebSocket optional for v2)
- Responsive design for desktop and tablet (mobile optional)
