$env:POSTGRES_DB = "ledgerlab_test"
$env:POSTGRES_PORT = "15433"
$env:PORT = "3001"
$env:KAFKA_BROKERS = "127.0.0.1:19092"
$env:KAFKA_TOPIC = "ledger.transfer-events.failure-lab.v1"
$env:KAFKA_CONSUMER_GROUP_ID = "ledgerlab-failure-lab-v1"
$env:KAFKA_CONSUMER_NAME = "failure-lab-v1"
$env:KAFKA_CONSUMER_ENABLED = "true"
$env:OUTBOX_PUBLISHER_ENABLED = "true"
$env:FAILURE_LAB_ENABLED = "true"

npm run dev