import os

# ruleid: chave-privada-em-env-py
chave = os.environ["EVM_PRIVATE_KEY"]

# ruleid: chave-privada-em-env-py
frase = os.getenv("WALLET_MNEMONIC")

# ok: chave-privada-em-env-py
key_id = os.environ.get("KMS_KEY_ID")
