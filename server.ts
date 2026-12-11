import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  PAGE_SIZE,
  parseFiltersAndSortFromQuery,
  querySchoolById,
  querySchoolsByIds,
  querySchoolSummariesByIds,
  querySchoolsCount,
  querySchoolsPage,
} from './src/server/schoolsQuery.ts';
import authHandler from './api/auth.ts';
import profileContributionsHandler from './api/contributions/profile.ts';
import reviewsHandler from './api/contributions/reviews.ts';
import photosHandler from './api/contributions/photos.ts';
import facultyHandler from './api/contributions/faculty.ts';
import moderationHandler from './api/moderation.ts';
import type { ApiRequest } from './src/server/httpHelpers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  // Photo uploads accept up to 8 MB JSON (holds 5 MB base64 image + metadata)
  app.use('/api/contributions/photos', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '64kb' }));

  // Auth, School Contributions, and Moderation API endpoints (same handlers as Vercel serverless functions)
  app.all('/api/auth', (req, res) => {
    void authHandler(req as unknown as ApiRequest, res);
  });
  app.all('/api/contributions/profile', (req, res) => {
    void profileContributionsHandler(req as unknown as ApiRequest, res);
  });
  app.all('/api/contributions/reviews', (req, res) => {
    void reviewsHandler(req as unknown as ApiRequest, res);
  });
  app.all('/api/contributions/photos', (req, res) => {
    void photosHandler(req as unknown as ApiRequest, res);
  });
  app.all('/api/contributions/faculty', (req, res) => {
    void facultyHandler(req as unknown as ApiRequest, res);
  });
  app.all('/api/moderation', (req, res) => {
    void moderationHandler(req as unknown as ApiRequest, res);
  });

  // Paginated Discover endpoint: strictly returns at most 24 school records per page
  app.get('/api/schools', async (req, res) => {
    try {
      const { filters, sortBy, page, invalidPage } = parseFiltersAndSortFromQuery(
        req.query as Record<string, unknown>,
      );

      if (invalidPage) {
        res.status(400).json({
          error: 'Invalid page number. Page must be a positive whole number.',
          code: 'INVALID_PAGE',
        });
        return;
      }

      const result = await querySchoolsPage({
        page,
        pageSize: PAGE_SIZE,
        filters,
        sortBy,
      });

      res.setHeader('Cache-Control', 'private, max-age=15');
      res.json(result);
    } catch (err) {
      console.error('GET /api/schools failed:', err);
      res.status(500).json({
        error: 'Could not load schools right now. Please try again.',
        code: 'SCHOOLS_FETCH_FAILED',
      });
    }
  });

  // Live filter preview count endpoint for FiltersDrawer (never transfers full list)
  app.get('/api/schools/count', async (req, res) => {
    try {
      const { filters } = parseFiltersAndSortFromQuery(
        req.query as Record<string, unknown>,
      );
      const totalCount = await querySchoolsCount(filters);
      res.json({ totalCount });
    } catch (err) {
      console.error('GET /api/schools/count failed:', err);
      res.status(500).json({
        error: 'Could not calculate matching school count.',
      });
    }
  });

  // Hydrate specific saved or compared schools by ID
  app.get('/api/schools/batch', async (req, res) => {
    try {
      const rawIds = req.query.ids;
      const ids =
        typeof rawIds === 'string'
          ? rawIds.split(',').map((s) => s.trim()).filter(Boolean)
          : Array.isArray(rawIds)
            ? rawIds.flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean)
            : [];

      const fields = typeof req.query.fields === 'string' ? req.query.fields : '';
      const items =
        fields === 'summary'
          ? await querySchoolSummariesByIds(ids)
          : await querySchoolsByIds(ids);
      res.json({ items });
    } catch (err) {
      console.error('GET /api/schools/batch failed:', err);
      res.status(500).json({
        error: 'Could not load requested schools.',
      });
    }
  });

  // Fetch single school profile by ID
  app.get('/api/schools/:id', async (req, res) => {
    try {
      const school = await querySchoolById(req.params.id);
      if (!school) {
        res.status(404).json({ error: 'School not found.' });
        return;
      }
      res.json({ school });
    } catch (err) {
      console.error('GET /api/schools/:id failed:', err);
      res.status(500).json({
        error: 'Could not load school profile.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Scholar server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Scholar server:', err);
  process.exit(1);
});
