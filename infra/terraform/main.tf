# Terraform Infrastructure Stub for Terra Intelligence (AWS/EKS + RDS PostGIS + S3 + ElastiCache)
terraform {
  required_version = ">= 1.6.0"
}

variable "environment" {
  type        = string
  default     = "staging"
  description = "Deployment environment (dev, staging, prod)"
}

variable "region" {
  type    = string
  default = "eu-central-1"
}

output "architecture_summary" {
  value = "Terra Intelligence infrastructure stub for ${var.environment} in ${var.region}: PostGIS RDS, S3 encrypted scientific store, Redis queue, EKS API/Worker/Web."
}
