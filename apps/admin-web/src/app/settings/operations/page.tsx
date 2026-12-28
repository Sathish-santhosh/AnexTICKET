'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Operations settings now live inside Settings; keep old links working. */
export default function OperationsSettingsRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/settings#products');
  }, [router]);
  return null;
}
