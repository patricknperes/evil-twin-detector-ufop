-- F07: Protecao complementar da auditoria administrativa.

REVOKE UPDATE, DELETE, TRUNCATE
ON TABLE public.etd_admin_audit
FROM service_role;

DROP TRIGGER IF EXISTS etd_audit_no_truncate
ON public.etd_admin_audit;

CREATE TRIGGER etd_audit_no_truncate
BEFORE TRUNCATE ON public.etd_admin_audit
FOR EACH STATEMENT
EXECUTE FUNCTION public.etd_audit_immutable();
