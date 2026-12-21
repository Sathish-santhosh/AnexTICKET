import { Global, Module } from '@nestjs/common';
import { LocalSandboxMalwareScanner, MALWARE_SCANNER } from './malware-scanner.provider';
import { StorageService } from './storage.service';

@Global()
@Module({
  providers: [
    LocalSandboxMalwareScanner,
    { provide: MALWARE_SCANNER, useExisting: LocalSandboxMalwareScanner },
    StorageService,
  ],
  exports: [StorageService],
})
export class StorageModule {}
