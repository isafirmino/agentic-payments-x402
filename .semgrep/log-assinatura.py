import logging

logger = logging.getLogger(__name__)
signature = "0x"
tarefa_id = "t1"

# ruleid: log-dado-de-assinatura-py
logger.info("assinado %s", signature)

# ruleid: log-dado-de-assinatura-py
print(signature)

# ok: log-dado-de-assinatura-py
logger.info("pagamento liquidado %s", tarefa_id)
