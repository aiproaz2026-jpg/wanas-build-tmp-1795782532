-- مسار موافقة الانضمام كان بيفشل بـpermission denied for function m_role
-- لأن المستخدم المسجل بينادي دالة بتقرأ الدور، ومالوش صلاحية على private.m_role.
-- المنح ده بيخلي طلب الانضمام والموافقة يشتغلوا فعليًا (اتأكد باختبار حقيقي).
grant usage on schema private to authenticated, anon;
grant execute on function private.m_role(uuid, uuid) to authenticated, anon;
