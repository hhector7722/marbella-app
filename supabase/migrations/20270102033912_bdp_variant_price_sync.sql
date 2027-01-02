-- Signed existing BDP directory collector supplies 15 prices for the verified PLU 21 only.
-- Keep recipes and public catalogue in sync without separate price authority.
CREATE FUNCTION private.sync_bdp_toast_variant_prices()
RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE
 prices jsonb := NEW.price_snapshot->'products'->'21';
BEGIN
 IF NEW.prices_captured_at IS NULL
   OR (OLD.prices_captured_at IS NOT NULL AND NEW.prices_captured_at <= OLD.prices_captured_at)
   OR jsonb_typeof(prices) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
 IF jsonb_array_length(prices) <> 15 THEN RETURN NEW; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY[0,1,5,6,10,11]) AS idx
     WHERE jsonb_typeof(prices->idx) IS DISTINCT FROM 'number') THEN RETURN NEW; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY[0,1,5,6,10,11]) AS idx
     WHERE (prices->>idx)::numeric <= 0 OR (prices->>idx)::numeric > 100000) THEN RETURN NEW; END IF;
 IF (SELECT count(*) FROM public.bdp_native_recipe_variants v JOIN public.recipes r ON r.id=v.recipe_id
     WHERE v.articulo_id=21 AND r.is_sellable AND
       ((v.native_proportion=1 AND v.native_label='TORRADES OLI' AND r.name='Tostadas') OR
        (v.native_proportion=2 AND v.native_label='TORRADES TOMÀQ' AND r.name='Tostadas tomate') OR
        (v.native_proportion=3 AND v.native_label='TORRADES PERNIL TOMAQ' AND r.name='Tostadas jamón'))) <> 3
    THEN RETURN NEW; END IF;
 UPDATE public.bdp_native_recipe_variants v SET
   price_carta=(prices->>((v.native_proportion-1)*5))::numeric,
   price_pavello=(prices->>((v.native_proportion-1)*5+1))::numeric,
   verified_at=NEW.prices_captured_at
 WHERE v.articulo_id=21 AND v.native_proportion IN (1,2,3) AND v.verified_at < NEW.prices_captured_at;
 UPDATE public.recipes r SET sale_price=v.price_carta, sales_price_pavello=v.price_pavello
 FROM public.bdp_native_recipe_variants v
 WHERE v.articulo_id=21 AND v.native_proportion IN (1,2,3) AND v.recipe_id=r.id
   AND v.verified_at=NEW.prices_captured_at
   AND (r.sale_price IS DISTINCT FROM v.price_carta OR r.sales_price_pavello IS DISTINCT FROM v.price_pavello);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION private.sync_bdp_toast_variant_prices() FROM public, anon, authenticated;
CREATE TRIGGER bdp_sync_toast_variant_prices
AFTER UPDATE OF price_snapshot,prices_captured_at ON public.bdp_customer_directory
FOR EACH ROW EXECUTE FUNCTION private.sync_bdp_toast_variant_prices();
