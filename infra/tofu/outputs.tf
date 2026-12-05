output "hosts" {
  description = "Public addresses per box. SSH goes over the tailnet, not these."
  value = {
    for key, host in linode_instance.host : host.label => {
      id   = host.id
      ipv4 = local.host_public_ipv4[key]
      ipv6 = split("/", host.ipv6)[0]
    }
  }
}

output "dns_records" {
  description = "Cloudflare records managed here."
  value       = sort([for record in cloudflare_dns_record.app : "${record.type} ${record.name}"])
}

output "artifacts_bucket" {
  description = "Private Object Storage bucket for artifacts."
  value       = linode_object_storage_bucket.artifacts.label
}

output "artifacts_mission_control_key_id" {
  description = "Linode id of the read-write artifact key held by Mission Control."
  value       = linode_object_storage_key.artifacts_mission_control.id
}

output "artifacts_origin_key_id" {
  description = "Linode id of the read-only artifact key held by the artifact origin."
  value       = linode_object_storage_key.artifacts_origin.id
}

output "artifacts_mission_control_access_key" {
  description = "Value for DASH_ARTIFACT_S3_ACCESS_KEY_ID."
  value       = linode_object_storage_key.artifacts_mission_control.access_key
  sensitive   = true
}

output "artifacts_mission_control_secret_key" {
  description = "Value for DASH_ARTIFACT_S3_SECRET_ACCESS_KEY."
  value       = linode_object_storage_key.artifacts_mission_control.secret_key
  sensitive   = true
}

output "artifacts_origin_access_key" {
  description = "Value for DASH_ARTIFACT_ORIGIN_S3_ACCESS_KEY_ID."
  value       = linode_object_storage_key.artifacts_origin.access_key
  sensitive   = true
}

output "artifacts_origin_secret_key" {
  description = "Value for DASH_ARTIFACT_ORIGIN_S3_SECRET_ACCESS_KEY."
  value       = linode_object_storage_key.artifacts_origin.secret_key
  sensitive   = true
}
