import 'dotenv/config';
import { Logger, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { AppModule } from './app.module';
import { loadEnv } from './config/env.config';

async function bootstrap() {
  const env = loadEnv();
  const app = await NestFactory.create(AppModule, { bufferLogs: false });
  const logger = new Logger('Bootstrap');

  app.use(
    helmet({
      contentSecurityPolicy: env.NODE_ENV === 'production' ? undefined : false,
      hsts: env.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false,
    }),
  );

  // Structured JSON logging with automatic redaction of credentials, tokens & PII
  app.use(
    pinoHttp({
      level: env.LOG_LEVEL,
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'res.headers["set-cookie"]',
          '*.password',
          '*.code',
          '*.otp',
          '*.challengeToken',
          '*.accessToken',
          '*.refreshToken',
        ],
        censor: '[REDACTED]',
      },
      autoLogging: {
        ignore: (req) => req.url === '/health/live',
      },
    }),
  );

  app.use(cookieParser());

  app.enableCors({
    origin: env.allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-CSRF-Token', 'Idempotency-Key'],
  });

  app.setGlobalPrefix('api', {
    exclude: ['health/live', 'health/ready'],
  });
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  if (env.SWAGGER_ENABLED) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('AnexTicket API')
      .setDescription(
        'AnexGATE / AnexSECURE Unified Product Support & All-India Field Operations Platform (CCTV, Routers, Firewalls, OT Shield) — REST API v1 (Admin-first triage & partner allocation workflow v4.0)',
      )
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  app.enableShutdownHooks();
  await app.listen(env.API_PORT, '0.0.0.0');
  logger.log(`AnexTicket API listening on http://localhost:${env.API_PORT} (env=${env.NODE_ENV})`);
  if (env.SWAGGER_ENABLED) {
    logger.log(`Swagger UI available at http://localhost:${env.API_PORT}/api/docs`);
  }
}

bootstrap().catch((err) => {
  console.error('Fatal API bootstrap failure:', err);
  process.exit(1);
});
