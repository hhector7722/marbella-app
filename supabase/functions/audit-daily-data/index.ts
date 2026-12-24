// Auth is explicitly verified before any database access; no service-role key leaves this function.
import { createHandler } from './audit-feed.mjs';
Deno.serve(createHandler({getEnv:(key:string)=>Deno.env.get(key)}));
