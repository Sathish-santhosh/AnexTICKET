import { KybCheckStatus, KybCheckType } from '@prisma/client';
import { SandboxKybProvider } from './kyb-provider.interface';

describe('SandboxKybProvider', () => {
  const provider = new SandboxKybProvider();

  it('routes provider outages to MANUAL_REVIEW and never auto-rejects', async () => {
    const result = await provider.runCheck({
      partnerId: 'partner-outage-1',
      checkType: KybCheckType.GST,
      legalName: 'KYB_DOWN Test Services Pvt Ltd',
      gstin: '29AAACA1234A1Z5',
    });

    expect(result.status).toBe(KybCheckStatus.MANUAL_REVIEW);
    expect(result.summary.autoRejected).toBe(false);
  });

  it('routes missing or invalid GSTIN/PAN/BANK to MANUAL_REVIEW', async () => {
    const missingGst = await provider.runCheck({
      partnerId: 'p-1',
      checkType: KybCheckType.GST,
      legalName: 'Normal Partner',
      gstin: null,
    });
    const invalidPan = await provider.runCheck({
      partnerId: 'p-1',
      checkType: KybCheckType.PAN,
      legalName: 'Normal Partner',
      pan: 'BADPAN',
    });
    const missingBank = await provider.runCheck({
      partnerId: 'p-1',
      checkType: KybCheckType.BANK,
      legalName: 'Normal Partner',
      bankAccountLast4: null,
    });

    expect(missingGst.status).toBe(KybCheckStatus.MANUAL_REVIEW);
    expect(invalidPan.status).toBe(KybCheckStatus.MANUAL_REVIEW);
    expect(missingBank.status).toBe(KybCheckStatus.MANUAL_REVIEW);
  });

  it('passes valid GSTIN, PAN, and bank details in sandbox mode', async () => {
    const gst = await provider.runCheck({
      partnerId: 'p-2',
      checkType: KybCheckType.GST,
      legalName: 'AnexTest Bengaluru Pvt Ltd',
      gstin: '29AAACA1234A1Z5',
    });
    const pan = await provider.runCheck({
      partnerId: 'p-2',
      checkType: KybCheckType.PAN,
      legalName: 'AnexTest Bengaluru Pvt Ltd',
      pan: 'AAACA1234A',
    });
    const bank = await provider.runCheck({
      partnerId: 'p-2',
      checkType: KybCheckType.BANK,
      legalName: 'AnexTest Bengaluru Pvt Ltd',
      bankAccountLast4: '4321',
      ifscPrefix: 'HDFC',
    });

    expect(gst.status).toBe(KybCheckStatus.PASSED);
    expect(pan.status).toBe(KybCheckStatus.PASSED);
    expect(bank.status).toBe(KybCheckStatus.PASSED);
  });
});
