import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Optional developer documentation must not prevent the API from starting. */
export function configureDevelopmentSwagger(
  app: INestApplication,
  environment: string | undefined,
  logger: { warn(message: string): void },
): boolean {
  if (environment === 'production') return false;
  try {
    const config = new DocumentBuilder()
      .setTitle('ETRA Platform API')
      .setDescription('منصة إترا التعليمية — REST API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
    return true;
  } catch (error) {
    // E.g. a coercing Date DTO unsupported by the JSON Schema converter.
    // Request validation still uses its original Zod schema.
    logger.warn(`Developer API documentation unavailable: ${error instanceof Error ? error.message : 'schema conversion failed'}`);
    return false;
  }
}
