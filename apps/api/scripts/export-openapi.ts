import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from '../src/app.module';

/**
 * Generates deterministic OpenAPI 3.1 JSON artifact for Orval/Flutter codegen & oasdiff CI checks.
 */
async function exportOpenApi() {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api', { exclude: ['health/live', 'health/ready'] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  const config = new DocumentBuilder()
    .setTitle('AnexTicket API')
    .setDescription(
      'AnexGATE / AnexSECURE Unified Product Support & Field Operations Platform — REST API v1',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  const outDir = path.resolve(__dirname, '../../../packages/api-client');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'openapi.json');
  fs.writeFileSync(outFile, JSON.stringify(document, null, 2));
  console.log(`Exported OpenAPI spec to ${outFile}`);
  await app.close();
}

exportOpenApi().catch((err) => {
  console.error(err);
  process.exit(1);
});
