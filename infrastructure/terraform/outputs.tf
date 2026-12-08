output "s3_bucket_name" {
  value = aws_s3_bucket.documents.bucket
}

output "sqs_queue_url" {
  value = aws_sqs_queue.ingestion.url
}

output "sqs_dlq_url" {
  value = aws_sqs_queue.ingestion_dlq.url
}

output "rds_endpoint" {
  value = aws_db_instance.postgres.endpoint
}

output "ecs_cluster_name" {
  value = aws_ecs_cluster.main.name
}

output "ecr_repositories" {
  value = {
    api    = aws_ecr_repository.api.repository_url
    worker = aws_ecr_repository.worker.repository_url
    web    = aws_ecr_repository.web.repository_url
  }
}
