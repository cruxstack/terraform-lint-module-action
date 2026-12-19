terraform {
  required_version = ">= 1.6"
}

variable "name" {
  description = "Name to greet."
  type        = string
}

output "greeting" {
  description = "Greeting for the name."
  value       = "hello ${var.name}"
}
