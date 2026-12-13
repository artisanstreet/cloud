delete from passwords_exchanges where expires_at <= :before::timestamptz returning id
