variable "proxmox_endpoint" {
  description = "URL de l'API Proxmox VE (ex: https://192.168.230.10:8006/)"
  type        = string
}

variable "proxmox_api_token" {
  description = "Token API Proxmox VE (format: user@realm!tokenid=secret)"
  type        = string
  sensitive   = true
}

variable "proxmox_node" {
  description = "Nom du nœud Proxmox VE cible"
  type        = string
  default     = "pve"
}

variable "template_vm_id" {
  description = "ID du template Cloud-init à cloner"
  type        = number
  default     = 9000
}

variable "vm_name" {
  description = "Nom de la VM créée"
  type        = string
  default     = "scam-staging-k3s"
}

variable "vm_id" {
  description = "ID de la VM sur Proxmox VE"
  type        = number
  default     = 200
}

variable "cpu_cores" {
  description = "Nombre de cœurs CPU alloués"
  type        = number
  default     = 2
}

variable "memory_mb" {
  description = "Mémoire RAM allouée (en Mo)"
  type        = number
  default     = 4096
}

variable "disk_size_gb" {
  description = "Taille du disque principal (en Go)"
  type        = number
  default     = 30
}

variable "datastore_id" {
  description = "Datastore Proxmox pour le disque de la VM"
  type        = string
  default     = "local-lvm"
}

variable "network_bridge" {
  description = "Bridge réseau Proxmox"
  type        = string
  default     = "vmbr0"
}

variable "vm_ip_cidr" {
  description = "Adresse IPv4 statique avec masque CIDR"
  type        = string
  default     = "192.168.230.50/24"
}

variable "vm_gateway" {
  description = "Passerelle IPv4 par défaut"
  type        = string
  default     = "192.168.230.2"
}

variable "admin_username" {
  description = "Nom de l'utilisateur administrateur créé par Cloud-init"
  type        = string
  default     = "devops"
}

variable "ssh_public_key" {
  description = "Clé publique SSH injectée pour l'utilisateur administrateur"
  type        = string
}

variable "ssh_private_key_path" {
  description = "Chemin local vers la clé privée SSH utilisée par Terraform pour exécuter ytech_hardening_v7.sh"
  type        = string
  default     = "~/.ssh/id_ed25519"
}

