locals {
  vm_ip = split("/", var.vm_ip_cidr)[0]
}

resource "proxmox_virtual_environment_file" "cloud_init_user_data" {
  content_type = "snippets"
  datastore_id = "local"
  node_name    = var.proxmox_node

  source_raw {
    data = templatefile("${path.module}/cloud-init/user-data.yaml", {
      admin_username = var.admin_username
      ssh_public_key = trimspace(var.ssh_public_key)
    })
    file_name = "${var.vm_name}-user-data.yaml"
  }
}

resource "proxmox_virtual_environment_vm" "scam_vm" {
  name      = var.vm_name
  node_name = var.proxmox_node
  vm_id     = var.vm_id
  

  clone {
    vm_id = var.template_vm_id
    full  = true
  }

  agent {
    enabled = true
  }

  cpu {
    cores = var.cpu_cores
    type  = "x86-64-v2-AES"
  }

  memory {
    dedicated = var.memory_mb
  }

  disk {
    datastore_id = var.datastore_id
    interface    = "scsi0"
    size         = var.disk_size_gb
  }

  network_device {
    bridge = var.network_bridge
    model  = "virtio"
  }

  initialization {
    datastore_id = var.datastore_id

    ip_config {
      ipv4 {
        address = var.vm_ip_cidr
        gateway = var.vm_gateway
      }
    }

    user_data_file_id = proxmox_virtual_environment_file.cloud_init_user_data.id
  }
}

resource "null_resource" "vm_hardening" {
  depends_on = [proxmox_virtual_environment_vm.scam_vm]

  triggers = {
    vm_id         = proxmox_virtual_environment_vm.scam_vm.id
    harden_sha256 = filesha256("${path.module}/../hardening/ytech_hardening_v7.sh")
  }

  connection {
    type        = "ssh"
    host        = local.vm_ip
    user        = var.admin_username
    private_key = file(pathexpand(var.ssh_private_key_path))
    timeout     = "5m"
  }

  provisioner "file" {
    source      = "${path.module}/../hardening/ytech_hardening_v7.sh"
    destination = "/tmp/ytech_hardening_v7.sh"
  }

  provisioner "remote-exec" {
    inline = [
      "chmod +x /tmp/ytech_hardening_v7.sh",
      "sudo /tmp/ytech_hardening_v7.sh",
      "rm -f /tmp/ytech_hardening_v7.sh"
    ]
  }
}

