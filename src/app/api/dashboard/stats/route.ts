import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const tenant = await prisma.tenant.findFirst();
    if (!tenant) {
      return NextResponse.json({ error: "No center found" }, { status: 404 });
    }

    const totalStudents = await prisma.student.count({ where: { tenantId: tenant.id } });
    const activeStudents = await prisma.student.count({ where: { tenantId: tenant.id, status: "ACTIVE" } });

    // Fees calculation
    const allInvoices = await prisma.feeInvoice.findMany({
      where: { tenantId: tenant.id },
      include: {
        student: {
          include: {
            parents: { include: { parent: true } },
          },
        },
      },
      orderBy: { dueDate: "asc" },
    });

    const totalCollected = allInvoices
      .filter((inv) => inv.status === "PAID")
      .reduce((sum, inv) => sum + inv.netAmount, 0);

    const pendingInvoices = allInvoices.filter(
      (inv) => inv.status === "PENDING" || inv.status === "OVERDUE"
    );

    const totalPendingFees = pendingInvoices.reduce((sum, inv) => sum + inv.netAmount, 0);
    const monthlyRevenue = totalCollected + totalPendingFees;

    // Today's attendance
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const todayAttendance = await prisma.attendance.findMany({
      where: { tenantId: tenant.id, date: today },
    });

    const presentCount = todayAttendance.filter((a) => a.status === "PRESENT").length;
    const absentCount = todayAttendance.filter((a) => a.status === "ABSENT").length;
    const todayAttendanceRate = totalStudents > 0 ? Math.round((presentCount / totalStudents) * 100) : 0;

    // Churn risk students
    const highRiskStudentsCount = await prisma.student.count({
      where: { tenantId: tenant.id, churnScore: { gte: 50 } },
    });

    // Inquiries & recent WhatsApp logs
    const newInquiriesThisWeek = await prisma.admissionInquiry.count({
      where: { tenantId: tenant.id },
    });

    const recentLogs = await prisma.whatsAppMessageLog.findMany({
      where: { tenantId: tenant.id },
      orderBy: { createdAt: "desc" },
      take: 3,
    });

    const urgentInvoices = pendingInvoices.slice(0, 2);

    return NextResponse.json({
      tenant,
      urgentInvoices,
      recentLogs,
      metrics: {
        totalStudents,
        activeStudents,
        monthlyRevenue,
        totalCollected,
        totalPendingFees,
        todayAttendanceRate,
        presentCount,
        absentCount,
        highRiskStudentsCount,
        newInquiriesThisWeek,
      },
    });
  } catch (err: any) {
    console.error("Dashboard stats error:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
