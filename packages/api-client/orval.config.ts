import { defineConfig } from 'orval';

/**
 * Generates strongly-typed TanStack Query v5 hooks & models directly from
 * NestJS OpenAPI 3.1 contract (`openapi.json`).
 * Regenerate anytime backend contracts change:
 *   pnpm openapi:export && pnpm --filter @anexticket/api-client generate
 */
export default defineConfig({
  anexticket: {
    input: {
      target: './openapi.json',
    },
    output: {
      mode: 'tags-split',
      target: './src/generated/endpoints.ts',
      schemas: './src/generated/model',
      client: 'react-query',
      override: {
        mutator: {
          path: './src/http-client.ts',
          name: 'orvalMutator',
        },
        query: {
          useQuery: true,
          useMutation: true,
        },
      },
    },
  },
});
