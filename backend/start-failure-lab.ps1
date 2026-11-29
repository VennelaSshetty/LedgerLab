$env:POSTGRES_DB = "ledgerlab_test"
$env:PORT = "3001"
$env:KAFKA_TOPIC = "ledger.transfer-events.failure-lab.v1"
$env:KAFKA_CONSUMER_GROUP_ID = "ledgerlab-failure-lab-v1"
$env:KAFKA_CONSUMER_NAME = "failure-lab-v1"
$env:KAFKA_CONSUMER_ENABLED = "true"
$env:OUTBOX_PUBLISHER_ENABLED = "true"

npm run dev
