import { Global, Module } from '@nestjs/common';
import { RedactionService } from './redaction.service';
import { StructuredLoggerService } from './logger.service';

/**
 * Global logging module. Exposes the centralized redaction boundary and
 * the structured logger to all feature modules.
 */
@Global()
@Module({
  providers: [RedactionService, StructuredLoggerService],
  exports: [RedactionService, StructuredLoggerService],
})
export class LoggingModule {}
