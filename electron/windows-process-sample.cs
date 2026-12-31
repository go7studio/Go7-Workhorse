using System;
using System.Globalization;
using System.Management;

// One numeric snapshot for the desk. Starting a PowerShell host for every
// cancelled turn can take longer than the entire stop deadline under load.
internal static class WindowsProcessSample
{
    private static int Main()
    {
        const string query = "SELECT ProcessId,ParentProcessId,WorkingSetSize,CreationDate FROM Win32_Process";
        try
        {
            using (var search = new ManagementObjectSearcher(query))
            using (var results = search.Get())
            {
                foreach (ManagementObject row in results)
                using (row)
                {
                    var created = row["CreationDate"] as string;
                    long ticks = string.IsNullOrEmpty(created) ? 0 : ManagementDateTimeConverter.ToDateTime(created).Ticks;
                    Console.WriteLine(string.Format(CultureInfo.InvariantCulture, "{0} {1} 0 {2} {3}",
                        row["ProcessId"], row["ParentProcessId"], row["WorkingSetSize"], ticks));
                }
            }
            return 0;
        }
        catch (Exception)
        {
            // The desk discards partial snapshots and reports unverified exits.
            return 1;
        }
    }
}
