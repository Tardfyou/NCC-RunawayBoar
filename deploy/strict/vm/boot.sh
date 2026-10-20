#!/bin/sh
set -eu
cloud-localds /data/seed.img /data/user-data /data/meta-data
if [ ! -f /data/runtime.qcow2 ]; then qemu-img create -f qcow2 -F qcow2 -b /data/base.img /data/runtime.qcow2 16G; fi
exec qemu-system-x86_64 -enable-kvm -cpu host -smp 2 -m 4096 -machine q35 -display none -monitor none -serial file:/data/serial.log -drive file=/data/runtime.qcow2,format=qcow2,if=virtio -drive file=/data/seed.img,format=raw,if=virtio -netdev user,id=net0,hostfwd=tcp:0.0.0.0:4222-:22 -device virtio-net-pci,netdev=net0 -no-reboot
