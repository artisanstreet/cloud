delete from phone_challenges where expires_at <= :before::timestamptz returning id
