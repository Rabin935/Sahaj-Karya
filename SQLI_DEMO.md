# SQL Injection Demonstration

## Safety Boundary

This demonstration is isolated to `GET /api/admin/reports/employee-search` on the `Sql-injection` branch.
Testing must be run only against a disposable local Docker Postgres database seeded from this repository.
Do not run these payloads against production, Supabase, or any database containing real user data.

## Vulnerable Endpoint

Route:

```text
GET /api/admin/reports/employee-search?name=<payload>
```

The vulnerable version uses a string-concatenated query with `prisma.$queryRawUnsafe`.
The field is intentionally realistic: an admin-only report generator that searches employees by name.

## Boolean-Blind Checks

True condition:

```text
' OR 1=1--
```

False condition:

```text
' OR 1=2--
```

The different row counts confirm injectable behavior. The same condition shape can be adapted to infer data one character at a time in a disposable seed database.

## UNION-Based Check

The endpoint returns three columns, so a UNION payload can align with `id`, `full_name`, and `position`.
For the disposable seed database, a representative payload is:

```text
' UNION SELECT id::text, email, role FROM users--
```

This demonstrates that an attacker could pivot from an employee report into unrelated table data when raw string concatenation is used.

## SQLMap Retest Target

Use the local app URL and an authenticated admin cookie/header from the disposable environment:

```text
sqlmap -u "http://localhost:4000/api/admin/reports/employee-search?name=test" --batch --risk=3 --level=5
```

The remediated version should report that the parameter does not appear injectable.
