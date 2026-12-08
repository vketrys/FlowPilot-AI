import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { initOpenTelemetry } from './observability/otel';
import { AppModule } from './app.module';
import { ApiExceptionFilter } from './common/filters/http-exception.filter';
import * as dotenv from 'dotenv';
import * as path from 'path';

// Load root .env in local development
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
initOpenTelemetry('flowpilot-api');

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { rawBody: true });

  app.useGlobalFilters(new ApiExceptionFilter());

  app.enableCors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    credentials: true,
  });

  const swaggerEnabled =
    process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true';

  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('FlowPilot AI API')
      .setDescription('Modular monolith REST API for FlowPilot AI workspace')
      .setVersion('0.1.0')
      .addBearerAuth()
      .addTag('Health', 'System and persistence health verification')
      .addTag('Auth', 'OIDC authentication and session identity')
      .addTag('Workspaces', 'Multi-tenant workspace and RBAC membership management')
      .addTag('Tasks', 'Workspace-scoped task management')
      .addTag('Documents', 'Workspace-scoped document upload and versioning')
      .addTag('RAG', 'Workspace-scoped retrieval-augmented Q&A with citations')
      .addTag('Agent', 'Bounded agent runs and immutable human-approval workflows')
      .addTag('Audit', 'Workspace audit trail')
      .build();

    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = process.env.API_PORT || 4000;
  await app.listen(port);
  console.log(`[FlowPilot API] Server running at http://localhost:${port}`);
  if (swaggerEnabled) {
    console.log(`[FlowPilot API] Swagger documentation at http://localhost:${port}/api/docs`);
  }
}

bootstrap().catch((err) => {
  console.error('[FlowPilot API] Startup error:', err);
  process.exit(1);
});
