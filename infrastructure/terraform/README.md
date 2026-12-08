# FlowPilot AI — Terraform Infrastructure

This directory defines the AWS infrastructure for FlowPilot AI (VPC, RDS PostgreSQL 16, private S3 documents bucket, SQS + DLQ, ECR repositories, and ECS Fargate cluster with least-privilege IAM).

> **Cost Notice:** Provisioning RDS and ECS Fargate incurs hourly AWS charges. Do **not** run `terraform apply` until you are ready to deploy and have an AWS Billing Budget alert configured. Run `terraform destroy` after temporary demo recordings.

## Usage
```bash
cd infrastructure/terraform
terraform init
terraform validate
terraform plan -var="db_password=REPLACE_WITH_SECURE_PASSWORD"
```
