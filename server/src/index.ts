// =============================================================================
// PageWhisper — Backend API Server (Phase C)
//
// Fastify-based API server for the SaaS platform
// =============================================================================

import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { z } from 'zod';

// -----------------------------------------------------------------------------
// Configuration
// -----------------------------------------------------------------------------

const config = {
  port: parseInt(process.env.PORT || '3000', 10),
  host: process.env.HOST || '0.0.0.0',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-in-production',
  corsOrigins: process.env.CORS_ORIGINS?.split(',') || ['chrome-extension://*', 'http://localhost:*'],
  rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '100', 10),
  rateLimitWindow: process.env.RATE_LIMIT_WINDOW || '1 minute',
};

// -----------------------------------------------------------------------------
// Server Setup
// -----------------------------------------------------------------------------

const server = Fastify({
  logger: {
    level: process.env.LOG_LEVEL || 'info',
    transport: process.env.NODE_ENV === 'development'
      ? { target: 'pino-pretty' }
      : undefined,
  },
});

// Register plugins
async function registerPlugins() {
  // CORS
  await server.register(cors, {
    origin: config.corsOrigins,
    credentials: true,
  });

  // JWT
  await server.register(jwt, {
    secret: config.jwtSecret,
  });

  // Rate limiting
  await server.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: config.rateLimitWindow,
  });
}

// -----------------------------------------------------------------------------
// Routes
// -----------------------------------------------------------------------------

// Health check
server.get('/health', async () => ({
  status: 'ok',
  timestamp: new Date().toISOString(),
  version: '1.0.0',
}));

// API info
server.get('/api/v1', async () => ({
  name: 'PageWhisper API',
  version: '1.0.0',
  endpoints: {
    auth: '/api/v1/auth',
    convert: '/api/v1/convert',
    user: '/api/v1/user',
    team: '/api/v1/team',
  },
}));

// Auth routes
server.post('/api/v1/auth/register', async (request, reply) => {
  const schema = z.object({
    email: z.string().email(),
    password: z.string().min(8),
    name: z.string().optional(),
  });

  const body = schema.parse(request.body);

  // TODO: Implement user registration
  return reply.status(201).send({
    message: 'User registered successfully',
    email: body.email,
  });
});

server.post('/api/v1/auth/login', async (request, reply) => {
  const schema = z.object({
    email: z.string().email(),
    password: z.string(),
  });

  const body = schema.parse(request.body);

  // TODO: Implement authentication
  const token = server.jwt.sign({ email: body.email, id: 'user-123' });

  return { token };
});

// Protected routes
server.register(async (protectedServer) => {
  protectedServer.addHook('onRequest', async (request) => {
    await request.jwtVerify();
  });

  // Get current user
  protectedServer.get('/api/v1/user/me', async (request) => {
    return { user: request.user };
  });

  // Convert component
  protectedServer.post('/api/v1/convert', async (request) => {
    const schema = z.object({
      component: z.object({
        cleanedHTML: z.string(),
        scopedCSS: z.string(),
      }),
      targetFramework: z.string(),
    });

    const body = schema.parse(request.body);

    // TODO: Implement AI conversion with server-side API key
    return {
      code: '// Generated code placeholder',
      language: 'tsx',
      usage: {
        promptTokens: 100,
        completionTokens: 50,
      },
    };
  });

  // Get conversion history
  protectedServer.get('/api/v1/user/history', async () => {
    // TODO: Implement history retrieval
    return {
      conversions: [],
      total: 0,
    };
  });

  // Team routes
  protectedServer.get('/api/v1/team', async () => {
    // TODO: Implement team retrieval
    return {
      team: null,
      members: [],
    };
  });
});

// -----------------------------------------------------------------------------
// Error Handling
// -----------------------------------------------------------------------------

server.setErrorHandler((error, request, reply) => {
  server.log.error(error);

  if (error.validation) {
    return reply.status(400).send({
      error: 'Validation Error',
      details: error.validation,
    });
  }

  if (error.statusCode === 401) {
    return reply.status(401).send({
      error: 'Unauthorized',
      message: 'Invalid or expired token',
    });
  }

  return reply.status(500).send({
    error: 'Internal Server Error',
    message: process.env.NODE_ENV === 'development' ? error.message : 'Something went wrong',
  });
});

// -----------------------------------------------------------------------------
// Start Server
// -----------------------------------------------------------------------------

async function start() {
  try {
    await registerPlugins();

    await server.listen({
      port: config.port,
      host: config.host,
    });

    server.log.info(`🚀 PageWhisper API running on http://${config.host}:${config.port}`);
  } catch (err) {
    server.log.error(err);
    process.exit(1);
  }
}

start();
