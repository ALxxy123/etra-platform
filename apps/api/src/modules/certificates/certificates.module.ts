import { Module, type Provider } from '@nestjs/common';
import { CertificatesController } from './certificates.controller';
import { CertificatesProcessor } from './certificates.processor';
import { CertificatesService } from './certificates.service';
import { CertificateDispatcher } from './certificate.dispatcher';
import { CertificateReconciliationService } from './certificate-reconciliation.service';
import { CertificateReadinessService } from './certificate-readiness.service';

// عامل الطابور يُسجَّل فقط عند تفعيل Redis (وإلا يحاول الاتصال ويغرق الكونسول)
const queueWorkers: Provider[] =
  process.env.REDIS_ENABLED === 'true' ? [CertificatesProcessor] : [];

@Module({
  controllers: [CertificatesController],
  providers: [
    CertificatesService,
    CertificateDispatcher,
    CertificateReconciliationService,
    CertificateReadinessService,
    ...queueWorkers,
  ],
  exports: [CertificatesService, CertificateDispatcher, CertificateReadinessService],
})
export class CertificatesModule {}
