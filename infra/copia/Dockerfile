# La copia de la base de Hedge (decisión 96): pg_dump y un Postgres vacío para probar que la copia se restaura.
#   gcloud builds submit infra/copia --config=infra/copia/cloudbuild.yaml …
FROM postgres:17-bookworm
COPY copia.sh /usr/local/bin/copia.sh
RUN chmod 0755 /usr/local/bin/copia.sh
ENTRYPOINT ["/usr/local/bin/copia.sh"]
