variable "project_name" {
  type        = string
  description = "Project prefix for AWS resources"
  default     = "flowpilot"
}

variable "environment" {
  type        = string
  description = "Deployment environment (dev, staging, prod)"
  default     = "prod"
}

variable "aws_region" {
  type        = string
  description = "AWS region for deployment"
  default     = "us-east-1"
}

variable "db_instance_class" {
  type        = string
  description = "RDS instance class"
  default     = "db.t4g.micro"
}

variable "db_password" {
  type        = string
  description = "Master password for RDS PostgreSQL (pass via TF_VAR_db_password or secrets manager)"
  sensitive   = true
}

variable "allowed_cors_origin" {
  type        = string
  description = "Frontend origin allowed for S3 presigned uploads"
  default     = "http://localhost:3000"
}

variable "github_repo" {
  type        = string
  description = "GitHub repository in owner/name format for OIDC deploy role"
  default     = "vketrys/FlowPilot-AI"
}
