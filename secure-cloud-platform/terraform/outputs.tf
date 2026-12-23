output "vm_name" {
  description = "Nom de la VM provisionnée"
  value       = proxmox_virtual_environment_vm.scam_vm.name
}

output "vm_id" {
  description = "ID de la VM sur Proxmox VE"
  value       = proxmox_virtual_environment_vm.scam_vm.vm_id
}

output "vm_ip" {
  description = "Adresse IP statique de la VM"
  value       = local.vm_ip
}

output "ssh_command" {
  description = "Commande SSH pour se connecter à la VM"
  value       = "ssh ${var.admin_username}@${local.vm_ip}"
}

