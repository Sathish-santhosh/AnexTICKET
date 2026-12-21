import { Global, Module } from '@nestjs/common';
import { KYB_PROVIDER, SandboxKybProvider } from './kyb-provider.interface';
import { KybWebhookController } from './kyb-webhook.controller';

@Global()
@Module({
  controllers: [KybWebhookController],
  providers: [
    SandboxKybProvider,
    { provide: KYB_PROVIDER, useExisting: SandboxKybProvider },
  ],
  exports: [KYB_PROVIDER],
})
export class KybModule {}
