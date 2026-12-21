-- NULL means that an account's weekly digest follows its preferred district.
-- Explicit subscriptions retain their district even when the profile changes.
ALTER TABLE public.digest_subscribers
  ALTER COLUMN district_id DROP NOT NULL;

DROP TRIGGER IF EXISTS on_user_profile_district_updated ON public.user_profiles;
DROP FUNCTION IF EXISTS public.sync_digest_subscriber_district();

UPDATE public.digest_subscribers AS subscriber
SET district_id = NULL
FROM public.user_profiles AS profile
WHERE subscriber.user_id = profile.id
  AND subscriber.district_id = COALESCE(profile.preferred_district_id, 'fairfax');

CREATE OR REPLACE FUNCTION public.handle_new_user_digest_subscribe()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.digest_subscribers (email, user_id, district_id)
  VALUES (NEW.email, NEW.id, NULL)
  ON CONFLICT (email) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';
