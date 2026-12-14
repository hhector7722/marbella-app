ALTER TABLE public.bdp_customer_directory
  ADD COLUMN price_snapshot jsonb,
  ADD COLUMN prices_captured_at timestamptz;
ALTER TABLE public.bdp_customer_directory
  ADD CONSTRAINT bdp_customer_price_snapshot_object
  CHECK (price_snapshot IS NULL OR jsonb_typeof(price_snapshot) = 'object');
