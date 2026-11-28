BEGIN READ ONLY;
DO $$
BEGIN
  IF current_user <> 'app_3dkid' OR session_user <> current_user
     OR NOT has_schema_privilege(current_user,'public','USAGE')
     OR has_schema_privilege(current_user,'public','CREATE')
     OR NOT has_table_privilege(current_user,'public."Product"','SELECT')
     OR NOT has_column_privilege(current_user,'public."User"','id','SELECT')
     OR NOT has_column_privilege(current_user,'public."User"','email','SELECT')
     OR NOT has_table_privilege(current_user,'public."Order"','SELECT')
     OR NOT has_table_privilege(current_user,'public."OrderNotification"','SELECT')
     OR NOT has_table_privilege(current_user,'public."CustomerFavorite"','INSERT')
     OR NOT has_column_privilege(current_user,'public."CustomerCart"','lines','UPDATE')
     OR NOT has_column_privilege(current_user,'public."Order"','paymentPageUrl','UPDATE')
     OR has_column_privilege(current_user,'public."User"','role','UPDATE')
     OR has_table_privilege(current_user,'public."Order"','DELETE')
     OR EXISTS (SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
         AND (c.relowner=current_user::regrole OR
           (c.relkind IN ('r','p','f') AND has_table_privilege(current_user,c.oid,'TRUNCATE'))))
  THEN RAISE EXCEPTION USING ERRCODE='OT103',MESSAGE='Restricted app role grant check failed'; END IF;
  PERFORM 1 FROM public."Product" LIMIT 1;
  PERFORM 1 FROM public."CustomerCart" LIMIT 1;
  PERFORM 1 FROM public."OrderNotification" LIMIT 1;
END $$;
COMMIT;
